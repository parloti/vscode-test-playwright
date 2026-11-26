import type { WebSocket } from "ws";

import type { VSCodeHandleObject } from "../protocol";
import type { VSCode, VSCodeFunctionOn, VSCodeHandle } from "./object-handle";
import type { EventListener } from "./transport";

import { EventEmitterHandle, ObjectHandle } from "./object-handle";
import { toRemoteParameter } from "./parameters";
import { VSCodeTransport } from "./transport";

interface EvaluatorDisposeOptions {
  releaseHandles?: boolean;
}

interface ReleaseOptions {
  dispose?: boolean;
}

export class VSCodeEvaluator {
  private _cache = new Map<number, ObjectHandle<unknown>>();

  private _transport: VSCodeTransport;

  constructor(ws: WebSocket, pageImpl: unknown, timeoutMs = 30_000) {
    this._transport = new VSCodeTransport(ws, pageImpl, timeoutMs);
    this._cache.set(0, new ObjectHandle(0, this));
  }

  async addListener(objectId: number, listener: EventListener) {
    if (!this._cache.has(objectId))
      throw new Error(`No handle with id ${String(objectId)}`);
    await this._transport.addListener(objectId, listener);
  }

  async dispose({ releaseHandles = true }: EvaluatorDisposeOptions = {}) {
    if (releaseHandles) {
      try {
        await Promise.all(
          this._cache.keys().map((objectId) => this.release(objectId)),
        );
      } catch {
        /* empty */
      }
    }
    this._transport.dispose();
  }

  async evaluate<R, On = VSCode>(
    objectId: number,
    returnHandle: false,
    function_: VSCodeFunctionOn<On, void, R>,
  ): Promise<R>;
  async evaluate<R, On = VSCode>(
    objectId: number,
    returnHandle: true,
    function_: VSCodeFunctionOn<On, void, R>,
  ): Promise<VSCodeHandle<R>>;
  async evaluate<R, Argument, On = VSCode>(
    objectId: number,
    returnHandle: false,
    function_: VSCodeFunctionOn<On, Argument, R>,
    argument?: Argument,
  ): Promise<R>;
  async evaluate<R, Argument, On = VSCode>(
    objectId: number,
    returnHandle: true,
    function_: VSCodeFunctionOn<On, Argument, R>,
    argument?: Argument,
  ): Promise<VSCodeHandle<R>>;
  async evaluate<R, Argument, On = VSCode>(
    objectId: number,
    returnHandle: boolean,
    function_: VSCodeFunctionOn<On, Argument, R>,
    argument?: Argument,
  ) {
    const parameters =
      argument === undefined ? [] : [toRemoteParameter(argument)];
    const { result } = await this._transport.sendAndWaitWithTrace(
      "invokeMethod",
      { fn: function_.toString(), objectId, params: parameters, returnHandle },
    );
    if (!returnHandle) return result as R;

    const handleObject = result as VSCodeHandleObject;
    let handle = this._cache.get(handleObject.objectId);
    if (!handle) {
      handle = new (
        handleObject.__vscodeHandle === "eventEmitter"
          ? EventEmitterHandle
          : ObjectHandle
      )(handleObject.objectId, this);
      this._cache.set(handleObject.objectId, handle);
    }
    return handle;
  }

  async release(objectId: number, options?: ReleaseOptions) {
    this._transport.clearListeners(objectId);
    if (!this._cache.delete(objectId)) return;
    await this._transport.sendAndWaitWithTrace("release", {
      objectId,
      ...options,
    });
  }

  async removeListener(objectId: number, listener: EventListener) {
    await this._transport.removeListener(objectId, listener);
  }

  rootHandle(): ObjectHandle {
    return this._cache.get(0) as ObjectHandle;
  }
}
