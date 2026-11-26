import type { WebSocket } from "ws";

import type {
  MessageRequestDataMap,
  MessageResponseDataMap,
  RequestMessage,
} from "../protocol";

import { decodeWebSocketMessage } from "../websocket-message";
import { invokeMethod } from "./invoke-method";
import { TrackedObjects } from "./objects";

export class VSCodeTestServer {
  private _objects: TrackedObjects;

  private _ws: WebSocket;

  constructor(ws: WebSocket) {
    this._ws = ws;
    this._objects = new TrackedObjects((objectId, event) => {
      this._emit(objectId, event);
    });
  }

  dispose() {
    this._ws.close();
    this._objects.disposeAll();
  }

  /**
   * Starts the server and keeps it running until the process exits, handling incoming WebSocket messages and dispatching events accordingly.
   * Returning from run() will kill vscode before electron.close(), so keep it alive until process exit.
   * @example
   * ```ts
   * const server = new VSCodeTestServer(ws);
   * await server.run();
   * ```
   */
  async run() {
    const processExit = new Promise((resolve) => process.on("exit", resolve));
    try {
      await new Promise<void>((resolve, reject) => {
        this._ws.on("message", (data) => {
          const message = JSON.parse(
            decodeWebSocketMessage(data),
          ) as unknown as RequestMessage;
          this._handleMessage(message);
        });
        this._ws.on("error", reject);
        this._ws.on("close", resolve);
      });
    } finally {
      this.dispose();
    }
    await processExit;
  }

  private _emit(objectId: number, event: unknown) {
    if (this._objects.hasEventListeners(objectId))
      this._send("dispatchEvent", undefined, { event, objectId });
  }

  private _handleMessage({ data, id, op }: RequestMessage) {
    if (id === undefined) {
      throw new Error(`Missing request id for op ${op}`);
    }

    switch (op) {
      case "registerEvent": {
        this._registerEvent(id, data);
        return;
      }
      case "release": {
        this._release(id, data);
        return;
      }
      case "unregisterEvent": {
        this._unregisterEvent(id, data);
        return;
      }
      case "invokeMethod": {
        void this._invokeMethodAndIgnoreErrors(
          id,
          data as MessageRequestDataMap["invokeMethod"],
        );
      }
    }
  }

  private async _invokeMethodAndIgnoreErrors(
    id: number,
    data: MessageRequestDataMap["invokeMethod"],
  ) {
    try {
      const response = await invokeMethod(this._objects, data);
      this._send("invokeMethod", id, response);
    } catch {
      /* empty */
    }
  }

  private _registerEvent(
    id: number,
    { objectId }: MessageRequestDataMap["registerEvent"],
  ) {
    if (objectId !== undefined) this._objects.registerEventListener(objectId);
    this._send("registerEvent", id);
  }

  private _release(
    id: number,
    { dispose, objectId }: MessageRequestDataMap["release"],
  ) {
    if (objectId !== undefined) this._objects.release(objectId, dispose);
    this._send("release", id);
  }

  private _send<K extends keyof MessageResponseDataMap>(
    op: K,
    id: number | undefined,
    data?: MessageResponseDataMap[K],
  ) {
    this._ws.send(JSON.stringify({ data, id, op }));
  }

  private _unregisterEvent(
    id: number,
    { objectId }: MessageRequestDataMap["unregisterEvent"],
  ) {
    if (objectId !== undefined) this._objects.unregisterEventListener(objectId);
    this._send("unregisterEvent", id);
  }
}
