import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EXPLICIT_NULL } from "../__tests__";
import {
  mockVscode,
  moduleLoad,
  waitForResponse,
  withRunningServer,
} from "./__tests__";

describe("invokeMethod", () => {
  beforeEach(() => {
    vi.resetModules();
    mockVscode.disposable.disposed = false;
    mockVscode.eventSubscriptions.length = 0;
  });

  afterEach(() => {
    moduleLoad.restore?.();
    moduleLoad.restore = undefined;
  });

  it("invokes methods on the root vscode context", async () => {
    await withRunningServer(async ({ mock }) => {
      mock.emitMessage(
        JSON.stringify({
          data: { fn: "(vscode) => vscode.version", params: [] },
          id: 1,
          op: "invokeMethod",
        }),
      );

      const response = await waitForResponse(mock, 1);

      expect(response).toMatchObject({
        data: { result: "1.test.0" },
        id: 1,
        op: "invokeMethod",
      });
    });
  });

  it("supports dynamic imports in remote functions", async () => {
    await withRunningServer(async ({ mock }) => {
      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "async () => typeof (await import('node:v8')).setFlagsFromString",
            params: [],
          },
          id: 1,
          op: "invokeMethod",
        }),
      );

      const response = await waitForResponse(mock, 1);
      expect(response.data).toStrictEqual({ result: "function" });
    });
  });

  it("invokes methods on a tracked object id", async () => {
    await withRunningServer(async ({ mock }) => {
      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(vscode) => vscode.window",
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
          data: { fn: "(window) => window.title", objectId, params: [] },
          id: 2,
          op: "invokeMethod",
        }),
      );

      const response = await waitForResponse(mock, 2);

      expect(response).toMatchObject({
        data: { result: "test-window" },
        id: 2,
        op: "invokeMethod",
      });
    });
  });

  it("deserializes primitive parameters", async () => {
    await withRunningServer(async ({ mock }) => {
      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(vscode, value, text, nothing) => ({ nothing, text, value })",
            params: [true, "ok", EXPLICIT_NULL],
          },
          id: 1,
          op: "invokeMethod",
        }),
      );

      const response = await waitForResponse(mock, 1);

      expect(response.data).toStrictEqual({
        result: { nothing: EXPLICIT_NULL, text: "ok", value: true },
      });
    });
  });

  it("deserializes nested handle parameters", async () => {
    await withRunningServer(async ({ mock }) => {
      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(vscode) => vscode.window",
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
            fn: "(vscode, payload) => payload",
            params: [
              {
                list: [{ __vscodeHandle: true, objectId }],
                nested: { __vscodeHandle: true, objectId },
              },
            ],
          },
          id: 2,
          op: "invokeMethod",
        }),
      );

      const response = await waitForResponse(mock, 2);

      expect(response.data).toStrictEqual({
        result: { list: [mockVscode.window], nested: mockVscode.window },
      });
    });
  });

  it("returns handles for plain objects and reuses existing ids", async () => {
    await withRunningServer(async ({ mock }) => {
      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(vscode) => vscode.window",
            params: [],
            returnHandle: true,
          },
          id: 1,
          op: "invokeMethod",
        }),
      );
      const first = await waitForResponse(mock, 1);

      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "(vscode) => vscode.window",
            params: [],
            returnHandle: true,
          },
          id: 2,
          op: "invokeMethod",
        }),
      );
      const second = await waitForResponse(mock, 2);

      expect(first.data).toStrictEqual({
        result: { __vscodeHandle: true, objectId: 1 },
      });
      expect(second.data).toStrictEqual({
        result: { __vscodeHandle: true, objectId: 1 },
      });
    });
  });

  it("serializes method errors", async () => {
    await withRunningServer(async ({ mock }) => {
      mock.emitMessage(
        JSON.stringify({
          data: { fn: "() => { throw new Error('boom'); }", params: [] },
          id: 1,
          op: "invokeMethod",
        }),
      );

      const response = await waitForResponse(mock, 1);

      expect(response.data).toMatchObject({ error: { message: "boom" } });
    });
  });

  it("serializes non-Error method failures", async () => {
    // Arrange
    await withRunningServer(async ({ mock }) => {
      // Act
      mock.emitMessage(
        JSON.stringify({
          data: {
            fn: "() => { throw { toString: () => 'non-error failure' }; }",
            params: [],
          },
          id: 1,
          op: "invokeMethod",
        }),
      );

      const response = await waitForResponse(mock, 1);

      // Assert
      expect(response.data).toMatchObject({
        error: { message: "non-error failure" },
      });
    });
  });
});
