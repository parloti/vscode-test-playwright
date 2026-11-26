import { expect, test } from "#root";

/**
 * Evaluates a function in the context of the VS Code main/extension process.
 */
type EvaluateInVSCode = (vscodeFunction: () => Promise<void>) => Promise<void>;

/**
 * Triggers garbage collection in the VS Code process.
 * @param evaluateInVSCode The function to evaluate code in VS Code.
 * @example
 * ```typescript
 * await triggerGarbageCollection(evaluateInVSCode);
 * ```
 */
async function triggerGarbageCollection(
  evaluateInVSCode: EvaluateInVSCode,
): Promise<void> {
  await evaluateInVSCode(async () => {
    const v8 = await import("node:v8");
    v8.setFlagsFromString("--expose_gc");
    const vm = await import("node:vm");
    const gc = vm.runInNewContext("gc") as () => void;
    gc();
  });
}

test("should fail when calling released handle", async ({
  evaluateHandleInVSCode,
}) => {
  // Arrange
  const arrayHandle = await evaluateHandleInVSCode(() => [] as string[]);

  // Act
  expect
    .soft(
      await arrayHandle.evaluate((array) => {
        array.push("hello");
        return array.length;
      }),
    )
    .toBe(1);
  await arrayHandle.release();

  // Assert
  await expect
    .soft(async () => {
      await arrayHandle.evaluate((array) => {
        array.push("hello");
      });
    })
    .rejects.toThrowError("Handle is released");
});

test("should free remote object from released handle", async ({
  evaluateHandleInVSCode,
  evaluateInVSCode,
}) => {
  // Arrange
  const arrayHandle = await evaluateHandleInVSCode(() => [] as string[]);
  const referenceHandle = await evaluateHandleInVSCode(
    (_, array) => new WeakRef(array),
    arrayHandle,
  );

  expect
    .soft(await referenceHandle.evaluate((reference) => reference.deref()))
    .toEqual([]);

  // Act
  await arrayHandle.release();
  await triggerGarbageCollection(evaluateInVSCode);

  // Assert
  await expect
    .poll(() => referenceHandle.evaluate((reference) => reference.deref()))
    .toBeUndefined();
});

test("should release and not dispose handle for disposable", async ({
  evaluateHandleInVSCode,
}) => {
  // Arrange
  const disposedHandle = await evaluateHandleInVSCode(
    () => [] as { dispose(): void }[],
  );
  const disposableHandle = await evaluateHandleInVSCode((_, disposed) => {
    const disposable = {
      dispose() {
        disposed.push(disposable);
      },
    };
  }, disposedHandle);

  // Act
  await disposableHandle.release();

  // Assert
  expect.soft(await disposedHandle.evaluate((d) => d.length)).toBe(0);
});

test("should release and dispose handle for disposable", async ({
  evaluateHandleInVSCode,
}) => {
  // Arrange
  const disposedHandle = await evaluateHandleInVSCode(
    () => [] as { dispose(): void }[],
  );
  const disposableHandle = await evaluateHandleInVSCode((_, disposed) => {
    const disposable = {
      dispose() {
        disposed.push(disposable);
      },
    };
    return disposable;
  }, disposedHandle);

  // Act
  await disposableHandle.release({ dispose: true });

  // Assert
  expect.soft(await disposedHandle.evaluate((d) => d.length)).toBe(1);
});

test("should throw", async ({ evaluateHandleInVSCode, evaluateInVSCode }) => {
  // Arrange & Act & Assert
  await expect
    .soft(
      evaluateInVSCode(() => {
        throw new Error("oops");
      }),
    )
    .rejects.toThrowError("oops");

  await expect
    .soft(
      evaluateHandleInVSCode(() => {
        throw new Error("oops handle");
      }),
    )
    .rejects.toThrowError("oops handle");
});
