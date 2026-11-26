import { describe, expect, it } from "vitest";

import { EXPLICIT_NULL } from "../__tests__";
import { autoRespond, createMockWebSocket, respond } from "./__tests__";
import { VSCodeEvaluator } from "./evaluator";
import { EventEmitterHandle, ObjectHandle } from "./object-handle";
import { toRemoteParameter } from "./parameters";

describe(toRemoteParameter, () => {
  it("passes through primitive and null values", () => {
    expect(toRemoteParameter(EXPLICIT_NULL)).toBeNull();
    expect(toRemoteParameter(42)).toBe(42);
    expect(toRemoteParameter("text")).toBe("text");
    expect(toRemoteParameter(true)).toBe(true);
    expect(toRemoteParameter(undefined)).toBeUndefined();
  });

  it("serializes unsupported values as empty objects", () => {
    expect(toRemoteParameter(() => void 0)).toStrictEqual({});
  });

  it("serializes nested handle arguments for remote invocation", async () => {
    // Arrange
    let capturedParams: undefined | unknown[];
    const mock = createMockWebSocket({
      onSend: (request) => {
        capturedParams = (request.data as { params: unknown[] }).params;
        respond(mock, request, { result: true });
      },
    });
    const evaluator = new VSCodeEvaluator(mock.ws, undefined);
    const childHandle = new ObjectHandle(7, evaluator);
    const eventHandle = new EventEmitterHandle(8, evaluator);

    // Act
    await evaluator.evaluate(0, false, () => void 0, {
      child: childHandle,
      event: eventHandle,
      list: [childHandle, 1, "x"],
      nested: { inner: childHandle },
    });

    // Assert
    expect(capturedParams).toStrictEqual([
      {
        child: { __vscodeHandle: true, objectId: 7 },
        event: { __vscodeHandle: "eventEmitter", objectId: 8 },
        list: [{ __vscodeHandle: true, objectId: 7 }, 1, "x"],
        nested: { inner: { __vscodeHandle: true, objectId: 7 } },
      },
    ]);
  });

  it("serializes primitive argument values", async () => {
    // Arrange
    const capturedParams: unknown[][] = [];
    const mock = createMockWebSocket({
      onSend: (request) => {
        if (request.op === "invokeMethod") {
          capturedParams.push((request.data as { params: unknown[] }).params);
        }
        autoRespond(mock, request);
      },
    });
    const evaluator = new VSCodeEvaluator(mock.ws, undefined);

    // Act
    await evaluator.evaluate(0, false, () => void 0, {
      count: 2,
      enabled: true,
      label: "test",
      missing: undefined,
    });
    await evaluator.evaluate(0, false, () => void 0);

    // Assert
    expect(capturedParams[0]).toStrictEqual([
      { count: 2, enabled: true, label: "test" },
    ]);
    expect(capturedParams[1]).toStrictEqual([]);
  });
});
