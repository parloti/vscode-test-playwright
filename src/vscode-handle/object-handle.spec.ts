import { describe, expect, it, vi } from "vitest";

import type { VSCodeEvaluator } from "./evaluator";

import { createEvaluatorMock } from "./__tests__";
import { EventEmitterHandle, ObjectHandle } from "./object-handle";

describe(ObjectHandle, () => {
  it("delegates evaluate calls to evaluator", async () => {
    // Arrange
    const evaluator = createEvaluatorMock();
    const handle = new ObjectHandle<number>(10, evaluator as VSCodeEvaluator);

    // Act
    const result = await handle.evaluate((value) => value + 1);

    // Assert
    expect(result).toBe("ok");
    expect(evaluator.evaluate).toHaveBeenCalledTimes(1);
    expect(evaluator.evaluate).toHaveBeenCalledWith(
      10,
      false,
      expect.any(Function),
      undefined,
    );
  });

  it("delegates evaluateHandle calls to evaluator", async () => {
    // Arrange
    const evaluator = createEvaluatorMock();
    const handle = new ObjectHandle<number>(10, evaluator as VSCodeEvaluator);

    // Act
    await handle.evaluateHandle((value) => value);

    // Assert
    expect(evaluator.evaluate).toHaveBeenCalledWith(
      10,
      true,
      expect.any(Function),
      undefined,
    );
  });

  it("releases via evaluator and blocks future evaluation", async () => {
    // Arrange
    const evaluator = createEvaluatorMock();
    const handle = new ObjectHandle<number>(11, evaluator as VSCodeEvaluator);

    // Act
    await handle.release();

    // Assert
    expect(evaluator.release).toHaveBeenCalledWith(11, undefined);
    expect(() => handle.evaluate((value) => value)).toThrow(
      "Handle is released",
    );
    expect(() => handle.evaluateHandle((value) => value)).toThrow(
      "Handle is released",
    );
  });

  it("forwards dispose option to evaluator on release", async () => {
    // Arrange
    const evaluator = createEvaluatorMock();
    const handle = new ObjectHandle<{ dispose: () => void }>(
      11,
      evaluator as VSCodeEvaluator,
    );

    // Act
    await handle.release({ dispose: true });

    // Assert
    expect(evaluator.release).toHaveBeenCalledWith(11, { dispose: true });
  });
});

describe(EventEmitterHandle, () => {
  it("delegates listener registration and removal", async () => {
    // Arrange
    const evaluator = createEvaluatorMock();
    const handle = new EventEmitterHandle<string>(
      12,
      evaluator as VSCodeEvaluator,
    );
    const listener = vi.fn();

    // Act
    await handle.addListener(listener);
    await handle.removeListener(listener);

    // Assert
    expect(evaluator.addListener).toHaveBeenCalledWith(12, listener);
    expect(evaluator.removeListener).toHaveBeenCalledWith(12, listener);
  });
});
