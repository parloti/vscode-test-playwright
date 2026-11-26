import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HandleResponse, SentMessage } from "./__tests__";

import {
  mockVscode,
  moduleLoad,
  waitForResponse,
  withRunningServer,
} from "./__tests__";

describe("TrackedObjects", () => {
  beforeEach(() => {
    vi.resetModules();
    mockVscode.disposable.disposed = false;
    mockVscode.eventSubscriptions.length = 0;
  });

  afterEach(() => {
    moduleLoad.restore?.();
    moduleLoad.restore = undefined;
  });

  it("returns event emitter handles and dispatches events to clients", async () => {
    await withRunningServer(async ({ mock }) => {
      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(vscode) => new vscode.EventEmitter()",
            params: [],
            returnHandle: true,
          },
          id: 1,
          op: "invokeMethod",
        }),
      );
      const handleResponse = await waitForResponse(mock, 1);
      const objectId = (handleResponse.data as { result: { objectId: number } })
        .result.objectId;

      expect(handleResponse.data).toStrictEqual({
        result: { __vscodeHandle: "eventEmitter", objectId },
      });

      mock.emitMessage(
        JSON.stringify({ data: { objectId }, id: 2, op: "registerEvent" }),
      );
      await waitForResponse(mock, 2);

      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(emitter) => { emitter.fire('event-payload'); }",
            objectId,
            params: [],
          },
          id: 3,
          op: "invokeMethod",
        }),
      );
      await waitForResponse(mock, 3);

      let dispatchMessage: SentMessage | undefined;
      await vi.waitUntil(
        () => {
          dispatchMessage = mock.sent.find(
            (message) => message.op === "dispatchEvent",
          );
          return dispatchMessage !== undefined;
        },
        { timeout: 1000 },
      );

      expect(dispatchMessage).toMatchObject({
        data: { event: "event-payload", objectId },
        op: "dispatchEvent",
      });
    });
  });

  it("does not dispatch events when no listeners are registered", async () => {
    await withRunningServer(async ({ mock }) => {
      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(vscode) => new vscode.EventEmitter()",
            params: [],
            returnHandle: true,
          },
          id: 1,
          op: "invokeMethod",
        }),
      );
      const handleResponse = await waitForResponse(mock, 1);
      const objectId = (handleResponse.data as { result: { objectId: number } })
        .result.objectId;

      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(emitter) => { emitter.fire('ignored'); }",
            objectId,
            params: [],
          },
          id: 2,
          op: "invokeMethod",
        }),
      );
      await waitForResponse(mock, 2);

      expect(mock.sent.some((message) => message.op === "dispatchEvent")).toBe(
        false,
      );
    });
  });

  it("responds to register and unregister event requests", async () => {
    await withRunningServer(async ({ mock }) => {
      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(vscode) => new vscode.EventEmitter()",
            params: [],
            returnHandle: true,
          },
          id: 1,
          op: "invokeMethod",
        }),
      );
      const handleResponse = await waitForResponse(mock, 1);
      const objectId = (handleResponse.data as { result: { objectId: number } })
        .result.objectId;

      mock.emitMessage(
        JSON.stringify({ data: { objectId }, id: 2, op: "registerEvent" }),
      );
      await waitForResponse(mock, 2);

      mock.emitMessage(
        JSON.stringify({ data: { objectId }, id: 3, op: "unregisterEvent" }),
      );
      const unregisterResponse = await waitForResponse(mock, 3);

      expect(unregisterResponse).toMatchObject({
        id: 3,
        op: "unregisterEvent",
      });
    });
  });

  it("acknowledges event requests without tracked listeners", async () => {
    // Arrange
    await withRunningServer(async ({ mock }) => {
      // Act
      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(vscode) => new vscode.EventEmitter()",
            params: [],
            returnHandle: true,
          },
          id: 1,
          op: "invokeMethod",
        }),
      );
      const handleResponse = await waitForResponse(mock, 1);
      const objectId = (handleResponse.data as HandleResponse).result.objectId;

      mock.emitMessage(
        JSON.stringify({ data: { objectId }, id: 2, op: "unregisterEvent" }),
      );
      await waitForResponse(mock, 2);

      mock.emitMessage(
        JSON.stringify({ data: {}, id: 3, op: "registerEvent" }),
      );
      await waitForResponse(mock, 3);

      mock.emitMessage(
        JSON.stringify({ data: { objectId: 99 }, id: 4, op: "registerEvent" }),
      );
      await waitForResponse(mock, 4);

      mock.emitMessage(
        JSON.stringify({ data: {}, id: 5, op: "unregisterEvent" }),
      );
      await waitForResponse(mock, 5);

      mock.emitMessage(
        JSON.stringify({
          data: { objectId: 99 },
          id: 6,
          op: "unregisterEvent",
        }),
      );
      const response = await waitForResponse(mock, 6);

      // Assert
      expect(response).toMatchObject({ id: 6, op: "unregisterEvent" });
    });
  });
});
