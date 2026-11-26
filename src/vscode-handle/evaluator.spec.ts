import { describe, expect, it, vi } from "vitest";

import { autoRespond, createMockWebSocket, respond } from "./__tests__";
import { VSCodeEvaluator } from "./evaluator";
import { EventEmitterHandle } from "./object-handle";

describe(VSCodeEvaluator, () => {
  it("exposes the root handle at object id 0", () => {
    // Arrange
    const mock = createMockWebSocket();

    // Act
    const evaluator = new VSCodeEvaluator(mock.ws, undefined);

    // Assert
    expect(evaluator.rootHandle().objectId).toBe(0);
  });

  it("evaluates methods and returns primitive results", async () => {
    // Arrange
    const mock = createMockWebSocket({
      onSend: (request) => {
        respond(mock, request, { result: "value" });
      },
    });
    const evaluator = new VSCodeEvaluator(mock.ws, undefined);

    // Act
    const result = await evaluator.evaluate(
      0,
      false,
      (vscode) => vscode.window,
    );

    // Assert
    expect(result).toBe("value");
    expect(mock.ws.send).toHaveBeenCalledWith(
      expect.stringContaining('"op":"invokeMethod"'),
    );
  });

  it("creates and caches returned handles", async () => {
    // Arrange
    const mock = createMockWebSocket({
      onSend: (request) => {
        respond(mock, request, {
          result: { __vscodeHandle: true, objectId: 3 },
        });
      },
    });
    const evaluator = new VSCodeEvaluator(mock.ws, undefined);

    // Act
    const first = await evaluator.evaluate(0, true, () => void 0);
    const second = await evaluator.evaluate(0, true, () => void 0);

    // Assert
    expect(first).toBe(second);
    expect(first.objectId).toBe(3);
  });

  it("creates event emitter handles from remote results", async () => {
    // Arrange
    const mock = createMockWebSocket({
      onSend: (request) => {
        respond(mock, request, {
          result: { __vscodeHandle: "eventEmitter", objectId: 4 },
        });
      },
    });
    const evaluator = new VSCodeEvaluator(mock.ws, undefined);

    // Act
    const handle = await evaluator.evaluate(0, true, () => void 0);

    // Assert
    expect(handle).toBeInstanceOf(EventEmitterHandle);
    expect(handle.objectId).toBe(4);
  });

  it("registers and dispatches event listeners", async () => {
    // Arrange
    const mock = createMockWebSocket({
      onSend: (request) => {
        autoRespond(mock, request, { handleObjectId: 5 });
      },
    });
    const evaluator = new VSCodeEvaluator(mock.ws, undefined);
    const handle = await evaluator.evaluate(0, true, () => void 0);
    const listener = vi.fn();

    // Act
    await evaluator.addListener(handle.objectId, listener);
    mock.emitMessage(
      JSON.stringify({
        data: { event: "payload", objectId: handle.objectId },
        op: "dispatchEvent",
      }),
    );

    // Assert
    expect(listener).toHaveBeenCalledWith("payload");
  });

  it("throws when registering listeners for unknown handles", async () => {
    // Arrange
    const mock = createMockWebSocket();
    const evaluator = new VSCodeEvaluator(mock.ws, undefined);

    // Act
    const registration = evaluator.addListener(99, vi.fn());

    // Assert
    await expect(registration).rejects.toThrow("No handle with id 99");
  });

  it("releases cached handles and forwards dispose options", async () => {
    // Arrange
    const mock = createMockWebSocket({
      onSend: (request) => {
        autoRespond(mock, request, { handleObjectId: 8 });
      },
    });
    const evaluator = new VSCodeEvaluator(mock.ws, undefined);
    const handle = await evaluator.evaluate(0, true, () => void 0);

    // Act
    await evaluator.release(handle.objectId, { dispose: true });

    // Assert
    const releaseRequest = vi.mocked(mock.ws.send).mock.calls.at(-1)?.[0];
    expect(releaseRequest).toEqual(
      expect.stringContaining(`"objectId":${String(handle.objectId)}`),
    );
    expect(releaseRequest).toEqual(expect.stringContaining('"dispose":true'));
    await expect(
      evaluator.addListener(handle.objectId, vi.fn()),
    ).rejects.toThrow(`No handle with id ${String(handle.objectId)}`);
  });

  it("no-ops when releasing handles that are not cached", async () => {
    // Arrange
    const mock = createMockWebSocket();
    const evaluator = new VSCodeEvaluator(mock.ws, undefined);

    // Act
    await evaluator.release(123);

    // Assert
    expect(mock.ws.send).not.toHaveBeenCalled();
  });

  it("rejects pending requests during dispose", async () => {
    // Arrange
    const mock = createMockWebSocket({
      onSend: (request) => {
        if (request.op === "release") {
          respond(mock, request, {});
        }
      },
    });
    const evaluator = new VSCodeEvaluator(mock.ws, undefined);
    const pending = evaluator.evaluate(0, false, () => void 0);

    // Act
    await evaluator.dispose();

    // Assert
    await expect(pending).rejects.toThrow(
      "No response for request 1 received from VSCode",
    );
  });

  it("tolerates release failures while disposing", async () => {
    // Arrange
    const mock = createMockWebSocket({
      onSend: (request) => {
        autoRespond(mock, request);
      },
    });
    const evaluator = new VSCodeEvaluator(mock.ws, undefined);
    vi.spyOn(evaluator, "release").mockRejectedValueOnce(
      new Error("release failed"),
    );

    // Act
    await evaluator.dispose();

    // Assert
    expect(mock.ws.removeListener).toHaveBeenCalledWith(
      "message",
      expect.any(Function),
    );
  });

  it("no-ops when removing a listener that was never added", async () => {
    // Arrange
    const mock = createMockWebSocket({
      onSend: (request) => {
        autoRespond(mock, request, { handleObjectId: 11 });
      },
    });
    const evaluator = new VSCodeEvaluator(mock.ws, undefined);
    const handle = await evaluator.evaluate(0, true, () => void 0);

    // Act
    await evaluator.removeListener(handle.objectId, vi.fn());

    // Assert
    expect(mock.ws.send).toHaveBeenCalledTimes(1);
  });
});
