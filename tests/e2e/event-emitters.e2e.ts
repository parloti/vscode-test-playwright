import { expect, test } from "#root";

test("should receive vscode events", async ({ evaluateHandleInVSCode }) => {
  // Arrange
  const emitterHandle = await evaluateHandleInVSCode(
    (vscode) => new vscode.EventEmitter<string>(),
  );
  let result: string | undefined;
  await emitterHandle.addListener((value) => {
    result = value;
  });

  // Act
  await emitterHandle.evaluate((emitter) => {
    emitter.fire("hello");
  });

  // Assert
  await expect.poll(() => result).toBe("hello");
});

test("should handle multiple listeners", async ({ evaluateHandleInVSCode }) => {
  // Arrange
  const emitterHandle = await evaluateHandleInVSCode(
    (vscode) => new vscode.EventEmitter<void>(),
  );
  const result: string[] = [];
  await emitterHandle.addListener(() => {
    result.push(`hello`);
  });
  await emitterHandle.addListener(() => {
    result.push(`bye`);
  });

  // Act
  await emitterHandle.evaluate((emitter) => {
    emitter.fire();
  });

  // Assert
  await expect.poll(() => result).toEqual(["hello", "bye"]);
});

test("should remove listener", async ({ evaluateHandleInVSCode }) => {
  // Arrange
  const emitterHandle = await evaluateHandleInVSCode(
    (vscode) => new vscode.EventEmitter<void>(),
  );
  let count = 0;
  const listener = () => {
    count++;
  };
  await emitterHandle.addListener(listener);

  // Act
  await emitterHandle.evaluate((emitter) => {
    emitter.fire();
  });
  expect.soft(count).toBe(1);
  await emitterHandle.evaluate((emitter) => {
    emitter.fire();
  });
  expect.soft(count).toBe(2);
  await emitterHandle.removeListener(listener);
  await emitterHandle.evaluate((emitter) => {
    emitter.fire();
  });

  // Assert
  expect.soft(count).not.toBe(3);
});

test("should trigger active listeners when one is removed", async ({
  evaluateHandleInVSCode,
}) => {
  // Arrange
  const emitterHandle = await evaluateHandleInVSCode(
    (vscode) => new vscode.EventEmitter<void>(),
  );
  const result: string[] = [];
  const helloListener = () => {
    result.push(`hello`);
  };
  const byeListener = () => {
    result.push(`bye`);
  };
  await emitterHandle.addListener(helloListener);
  await emitterHandle.addListener(byeListener);

  // Act
  await emitterHandle.evaluate((emitter) => {
    emitter.fire();
  });
  await emitterHandle.removeListener(byeListener);
  await emitterHandle.evaluate((emitter) => {
    emitter.fire();
  });

  // Assert
  await expect.poll(() => result).toEqual(["hello", "bye", "hello"]);
});
