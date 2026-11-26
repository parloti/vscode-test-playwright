import type VSCode from "vscode";

import { createRequire } from "node:module";

import type { VSCodeHandleObject } from "../protocol";

const require = createRequire(import.meta.url);

const vscodeModule: VSCodeModule = { value: undefined };

interface VSCodeModule {
  value: typeof VSCode | undefined;
}

export class TrackedObjects {
  get objectsById(): ReadonlyMap<number, unknown> {
    return this._objectsById;
  }

  private _emit: (objectId: number, event: unknown) => void;

  private _eventEmitters = new Map<
    number,
    { dispose: () => void; listenerCount: number }
  >();

  private _idByObjects = new Map<unknown, number>();

  private _lastObjectId = 0;

  private _objectsById = new Map<number, unknown>();

  constructor(emit: (objectId: number, event: unknown) => void) {
    this._emit = emit;
    const vscode = getVSCode();
    this._idByObjects.set(vscode, 0);
    this._objectsById.set(0, vscode);
  }

  context(objectId?: number): unknown {
    return objectId ? this._objectsById.get(objectId) : getVSCode();
  }

  disposeAll() {
    const emitters = this._eventEmitters.values().toArray();
    this._eventEmitters.clear();
    for (const emitter of emitters) emitter.dispose();
  }

  hasEventListeners(objectId: number): boolean {
    return Boolean(this._eventEmitters.get(objectId)?.listenerCount);
  }

  registerEventListener(objectId: number) {
    const event = this._eventEmitters.get(objectId);
    if (event) event.listenerCount++;
  }

  release(objectId: number, dispose?: boolean) {
    const object = this._objectsById.get(objectId);
    if (object === undefined) return;
    this._objectsById.delete(objectId);
    this._idByObjects.delete(object);
    this._eventEmitters.get(objectId)?.dispose();
    this._eventEmitters.delete(objectId);
    if (
      !dispose ||
      !object ||
      (typeof object !== "object" && typeof object !== "function")
    )
      return;
    const disposeMethod = Reflect.get(object, "dispose") as unknown;
    if (typeof disposeMethod === "function")
      Reflect.apply(disposeMethod, object, []);
  }

  trackHandle(result: unknown): VSCodeHandleObject {
    const existingObjectId = this._idByObjects.get(result);
    if (existingObjectId !== undefined) {
      return { __vscodeHandle: true, objectId: existingObjectId };
    }
    const createdObjectId = ++this._lastObjectId;
    this._objectsById.set(createdObjectId, result);
    this._idByObjects.set(result, createdObjectId);
    if (result instanceof getVSCode().EventEmitter) {
      const disposable = result.event((event) => {
        this._emit(createdObjectId, event);
      });
      this._eventEmitters.set(createdObjectId, {
        dispose: () => {
          disposable.dispose();
        },
        listenerCount: 0,
      });
      return { __vscodeHandle: "eventEmitter", objectId: createdObjectId };
    }
    return { __vscodeHandle: true, objectId: createdObjectId };
  }

  unregisterEventListener(objectId: number) {
    const event = this._eventEmitters.get(objectId);
    if (event && event.listenerCount > 0) event.listenerCount--;
  }
}

/**
 * Lazily loads the `vscode` module, which is only available inside the VS Code
 * extension host. Deferring the require keeps this module importable from
 * regular Node.js processes (e.g. when consumers import the package barrel).
 * @returns The VS Code API module.
 * @example
 * ```typescript
 * const api = getVSCode();
 * ```
 */
function getVSCode(): typeof import("vscode") {
  vscodeModule.value ??= require("vscode") as typeof import("vscode");
  return vscodeModule.value;
}
