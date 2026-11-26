import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HandleResponse } from "./__tests__";

import {
  createMockServerWebSocket,
  loadInjectedModule,
  mockVscode,
  moduleLoad,
  waitForResponse,
  withRunningServer,
} from "./__tests__";

describe("VSCodeTestServer", () => {
  beforeEach(() => {
    vi.resetModules();
    mockVscode.disposable.disposed = false;
    mockVscode.eventSubscriptions.length = 0;
  });

  afterEach(() => {
    moduleLoad.restore?.();
    moduleLoad.restore = undefined;
  });

  it("releases tracked objects and optionally disposes them", async () => {
    await withRunningServer(async ({ mock }) => {
      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(vscode) => vscode.disposable",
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
          data: { dispose: true, objectId },
          id: 2,
          op: "release",
        }),
      );
      await waitForResponse(mock, 2);

      expect(mockVscode.disposable.disposed).toBe(true);
    });
  });

  it("handles release requests for missing and non-disposable objects", async () => {
    // Arrange
    await withRunningServer(async ({ mock }) => {
      // Act
      mock.emitMessage(JSON.stringify({ data: {}, id: 1, op: "release" }));
      await waitForResponse(mock, 1);

      mock.emitMessage(
        JSON.stringify({
          data: { dispose: true, objectId: 99 },
          id: 2,
          op: "release",
        }),
      );
      await waitForResponse(mock, 2);

      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(vscode) => vscode.window",
            params: [],
            returnHandle: true,
          },
          id: 3,
          op: "invokeMethod",
        }),
      );
      const firstHandle = await waitForResponse(mock, 3);
      const firstObjectId = (firstHandle.data as HandleResponse).result
        .objectId;

      mock.emitMessage(
        JSON.stringify({
          data: { dispose: false, objectId: firstObjectId },
          id: 4,
          op: "release",
        }),
      );
      await waitForResponse(mock, 4);

      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(vscode) => vscode.window",
            params: [],
            returnHandle: true,
          },
          id: 5,
          op: "invokeMethod",
        }),
      );
      const secondHandle = await waitForResponse(mock, 5);
      const secondObjectId = (secondHandle.data as HandleResponse).result
        .objectId;

      mock.emitMessage(
        JSON.stringify({
          data: { dispose: true, objectId: secondObjectId },
          id: 6,
          op: "release",
        }),
      );
      const response = await waitForResponse(mock, 6);

      // Assert
      expect(response).toMatchObject({ id: 6, op: "release" });
    });
  });

  it("releases primitive handles without invoking dispose", async () => {
    await withRunningServer(async ({ mock }) => {
      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(vscode) => 'primitive'",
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
          data: { dispose: true, objectId },
          id: 2,
          op: "release",
        }),
      );
      const response = await waitForResponse(mock, 2);

      expect(response).toMatchObject({ id: 2, op: "release" });
    });
  });

  it("ignores invokeMethod requests for missing object ids", async () => {
    await withRunningServer(async ({ mock }) => {
      mock.emitMessage(
        JSON.stringify({
          data: { fn: "(ctx) => ctx", objectId: 99, params: [] },
          id: 1,
          op: "invokeMethod",
        }),
      );

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(mock.sent.some((message) => message.id === 1)).toBe(false);
    });
  });

  it("disposes websocket and event subscriptions on close", async () => {
    // Arrange
    let exitHandler: ((code?: number) => void) | undefined;
    const processOn = vi
      .spyOn(process, "on")
      .mockImplementation((event, handler) => {
        if (event === "exit") {
          exitHandler = handler as (code?: number) => void;
        }
        return process;
      });

    const { VSCodeTestServer } = await loadInjectedModule();
    const mock = createMockServerWebSocket();
    const server = new VSCodeTestServer(mock.ws);
    const runPromise = server.run();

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
    await waitForResponse(mock, 1);
    const [eventSubscription] = mockVscode.eventSubscriptions;

    mock.emitClose();
    exitHandler?.(0);
    await runPromise;

    // Assert
    expect(mock.close).toHaveBeenCalledWith();
    expect(eventSubscription?.dispose).toHaveBeenCalledOnce();

    processOn.mockRestore();
  });

  it("throws when a request is missing an id", async () => {
    await withRunningServer(({ mock }) => {
      expect(() => {
        mock.emitMessage(JSON.stringify({ data: {}, op: "registerEvent" }));
      }).toThrow("Missing request id for op registerEvent");
    });
  });
});
