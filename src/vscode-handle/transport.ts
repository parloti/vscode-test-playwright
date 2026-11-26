import type { WebSocket } from "ws";

import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";

import type {
  MessageRequestDataMap,
  MessageResponseDataMap,
  ResponseMessage,
} from "../protocol";
import type { TraceCallMetadata, TracingPage } from "./trace-types";

import { decodeWebSocketMessage } from "../websocket-message";
import { createRemoteError } from "./remote-error";

export type EventListener = (event: never) => unknown;

interface PendingRequest {
  reject: (error: unknown) => void;

  resolve: (response: unknown) => void;

  timeout?: ReturnType<typeof setTimeout>;
}

export class VSCodeTransport {
  private _disposed = false;

  private _expiredRequests = new Set<number>();

  private _failureError: Error | undefined;

  private _lastId = 0;

  private _listeners = new Map<number, Set<EventListener>>();

  private _page: TracingPage | undefined;

  private _pending = new Map<number, PendingRequest>();

  private _timeoutMs: number;

  private _ws: WebSocket;

  constructor(ws: WebSocket, pageImpl: unknown, timeoutMs = 30_000) {
    this._ws = ws;
    this._page = pageImpl as TracingPage | undefined;
    this._timeoutMs = timeoutMs;
    this._ws.on("message", this._messageHandler);
    if (
      typeof (this._ws as unknown as { once?: unknown }).once !== "function"
    ) {
      return;
    }

    this._ws.on("close", this._closeHandler);
    this._ws.on("error", this._errorHandler);
  }

  async addListener(objectId: number, listener: EventListener) {
    let listeners = this._listeners.get(objectId);
    if (!listeners) {
      listeners = new Set();
      this._listeners.set(objectId, listeners);
    }

    if (listeners.has(listener)) return;

    listeners.add(listener);
    try {
      await this._sendAndWait("registerEvent", { objectId });
    } catch (error) {
      listeners.delete(listener);
      if (listeners.size === 0) this._listeners.delete(objectId);
      throw error;
    }
  }

  clearListeners(objectId: number) {
    this._listeners.delete(objectId);
  }

  dispose() {
    this._ws.removeListener("message", this._messageHandler);
    this._ws.removeListener("close", this._closeHandler);
    this._ws.removeListener("error", this._errorHandler);
    this._listeners.clear();
    this._expiredRequests.clear();
    this._disposed = true;
    this._failureError ??= new Error("VS Code transport was disposed");
    for (const [id, { reject, timeout }] of this._pending) {
      if (timeout) clearTimeout(timeout);
      reject(
        new Error(`No response for request ${String(id)} received from VSCode`),
      );
    }
    this._pending.clear();
  }

  async removeListener(objectId: number, listener: EventListener) {
    const listeners = this._listeners.get(objectId);
    if (!listeners?.has(listener)) return;
    listeners.delete(listener);
    await this._sendAndWait("unregisterEvent", { objectId });
  }

  async sendAndWaitWithTrace<K extends keyof MessageRequestDataMap>(
    op: K,
    data: MessageRequestDataMap[K],
  ): Promise<MessageResponseDataMap[K]> {
    if (!this._page) return await this._sendAndWait(op, data);

    const tracing = this._page.context().tracing;
    const frame = this._page.mainFrame();
    const metadata: TraceCallMetadata = {
      endTime: 0,
      frameId: frame.guid,
      id: `vscodecall@${randomUUID()}`,
      internal: false,
      log: [] as string[],
      method: (data as MessageRequestDataMap["invokeMethod"]).returnHandle
        ? "evaluateHandle"
        : "evaluate",
      objectId: frame.guid,
      pageId: this._page.guid,
      params: { data, op },
      startTime: performance.now(),
      type: "vscodeHandle",
    };
    await tracing.onBeforeCall(frame, metadata);
    let error: TraceCallMetadata["error"];
    let result: TraceCallMetadata["result"];
    try {
      result = await this._sendAndWait(op, data);
      return result as MessageResponseDataMap[K];
    } catch (error_) {
      const error__ =
        error_ instanceof Error ? error_ : new Error(String(error_));
      error = {
        error: {
          message: error__.message,
          name: error__.name,
          stack: error__.stack,
        },
      };
      throw error_;
    } finally {
      await tracing.onAfterCall(frame, {
        ...metadata,
        endTime: performance.now(),
        error,
        result,
      });
    }
  }

  private _closeHandler = (code: number, reason: Buffer) => {
    const detail = reason.toString();
    this._failPending(
      new Error(
        detail
          ? `VS Code connection closed: ${detail}`
          : `VS Code connection closed with code ${String(code)}`,
      ),
    );
  };

  private _errorHandler = (error: Error) => {
    this._failPending(error);
  };

  private _failPending(error: Error) {
    this._disposed = true;
    this._failureError ??= error;
    for (const { reject, timeout } of this._pending.values()) {
      if (timeout) clearTimeout(timeout);
      reject(error);
    }
    this._pending.clear();
    this._expiredRequests.clear();
  }

  private _messageHandler = (data: WebSocket.RawData) => {
    this._responseHandler(decodeWebSocketMessage(data));
  };

  private _responseHandler = (json: string) => {
    const { data, id, op } = JSON.parse(json) as ResponseMessage;

    if (op === "dispatchEvent") {
      const { event, objectId } =
        data as MessageResponseDataMap["dispatchEvent"];
      if (objectId === undefined) {
        return;
      }
      const listeners = this._listeners.get(objectId);
      if (listeners) {
        for (const listener of listeners) listener(event as never);
      }
      return;
    }

    if (id === undefined) {
      throw new Error(`Could not find request ID for response op ${op}`);
    }
    if (!this._pending.has(id)) {
      if (this._expiredRequests.delete(id)) return;
      throw new Error(
        `Could not find promise for request with ID ${String(id)}`,
      );
    }
    const pendingRequest = this._pending.get(id);
    if (!pendingRequest) {
      throw new Error(
        `Could not resolve pending request with ID ${String(id)}`,
      );
    }
    const { reject, resolve } = pendingRequest;
    if (pendingRequest.timeout) clearTimeout(pendingRequest.timeout);
    this._pending.delete(id);

    switch (op) {
      case "invokeMethod": {
        const { error, result } =
          data as MessageResponseDataMap["invokeMethod"];
        if (error) {
          reject(createRemoteError(error));
        } else {
          resolve({ result });
        }
        return;
      }
      case "registerEvent":
      case "release":
      case "unregisterEvent": {
        resolve(undefined);
        return;
      }
    }
  };

  private async _sendAndWait<K extends keyof MessageRequestDataMap>(
    op: K,
    data: MessageRequestDataMap[K],
  ): Promise<MessageResponseDataMap[K]> {
    if (this._disposed) {
      throw (
        this._failureError ?? new Error("VS Code transport is not connected")
      );
    }
    const id = ++this._lastId;
    return await new Promise<MessageResponseDataMap[K]>((resolve, reject) => {
      const timeout =
        this._timeoutMs > 0
          ? setTimeout(() => {
              if (!this._pending.delete(id)) return;
              this._expiredRequests.add(id);
              if (this._expiredRequests.size > 1000) {
                const oldestExpiredRequest = this._expiredRequests
                  .values()
                  .next().value;
                if (oldestExpiredRequest !== undefined)
                  this._expiredRequests.delete(oldestExpiredRequest);
              }
              reject(
                new Error(
                  `VS Code request ${String(id)} (${op}) timed out after ${String(this._timeoutMs)} ms`,
                ),
              );
            }, this._timeoutMs)
          : undefined;
      this._pending.set(id, {
        reject,
        resolve: (response) => {
          resolve(response as MessageResponseDataMap[K]);
        },
        ...(timeout && { timeout }),
      });
      try {
        this._ws.send(JSON.stringify({ data, id, op }));
      } catch (error) {
        if (timeout) clearTimeout(timeout);
        this._pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }
}
