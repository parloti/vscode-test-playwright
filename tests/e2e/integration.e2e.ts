import { expect, test } from "#root";

test("should execute command", async ({ evaluateInVSCode, workbox }) => {
  // Arrange & Act
  await evaluateInVSCode((vscode) =>
    vscode.commands.executeCommand("example.helloWorld"),
  );

  // Assert
  const toast = workbox
    .locator(".notification-list-item")
    .filter({ hasText: "Hello World!" });
  await expect
    .soft(toast.locator(".notification-list-item-icon"))
    .toHaveClass(/codicon-info/);
  await expect
    .soft(toast.locator(".notification-list-item-message"))
    .toContainText("Hello World!");
});

test("should drag and drop in webview", async ({
  evaluateInVSCode,
  workbox,
}) => {
  // Arrange
  await evaluateInVSCode((vscode) =>
    vscode.commands.executeCommand("example.showView", "drag"),
  );
  await workbox.getByRole("tab", { exact: true, name: "drag" }).click();
  await workbox.waitForTimeout(1500);

  // Act
  const webview = workbox
    .locator("iframe")
    .contentFrame()
    .locator("iframe")
    .contentFrame();
  await expect
    .soft(webview.locator("#droppable"))
    .not.toHaveText("Drag into rectangle");
  await webview.locator("#draggable").dragTo(webview.locator("#droppable"));

  // Assert
  await expect
    .soft(webview.locator("#droppable"))
    .toHaveText("Drag into rectangle");
});

test("ensure editor is open", async ({ evaluateInVSCode }) => {
  // Arrange & Act
  const openUris = await evaluateInVSCode(async (vscode, path) => {
    await vscode.commands.executeCommand("vscode.open", vscode.Uri.parse(path));
    return vscode.window.visibleTextEditors.map((e) =>
      e.document.uri.toString(),
    );
  }, "untitled:/empty.txt");

  // Assert
  expect.soft(openUris).toEqual(["untitled:/empty.txt"]);
});

test("write text into new document", async ({
  evaluateHandleInVSCode,
  evaluateInVSCode,
}) => {
  // Arrange
  const editorHandle = await evaluateHandleInVSCode(async (vscode, path) => {
    return await vscode.window.showTextDocument(vscode.Uri.parse(path));
  }, "untitled:/hello.txt");

  // Act
  await evaluateInVSCode(async (vscode, editor) => {
    const activeEditor = await vscode.window.showTextDocument(editor.document);
    await activeEditor.edit((edit) => {
      edit.insert(new vscode.Position(0, 0), "Hello, World!");
    });
  }, editorHandle);

  // Assert
  const text = await editorHandle.evaluate((editor) =>
    editor.document.getText(),
  );

  expect.soft(text).toBe(`Hello, World!`);
});

test("listen to document changes", async ({
  evaluateHandleInVSCode,
  evaluateInVSCode,
}) => {
  // Arrange
  const editorHandle = await evaluateHandleInVSCode(async (vscode, path) => {
    return await vscode.window.showTextDocument(vscode.Uri.parse(path));
  }, "untitled:/hello.txt");

  const documentUri = await editorHandle.evaluate((editor) =>
    editor.document.uri.toString(),
  );
  const documentChangedHandle = await evaluateHandleInVSCode((vscode, uri) => {
    const documentChanged = new vscode.EventEmitter<string>();
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.toString() === uri && e.contentChanges.length > 0) {
        documentChanged.fire(e.document.getText());
      }
    });
    return documentChanged;
  }, documentUri);

  const documentChanges: string[] = [];
  await documentChangedHandle.addListener((change) => {
    documentChanges.push(change);
  });

  // Act
  await evaluateInVSCode(async (vscode, editor) => {
    const activeEditor = await vscode.window.showTextDocument(editor.document);
    await activeEditor.edit((edit) => {
      edit.insert(new vscode.Position(0, 0), "Hello, World!");
    });
  }, editorHandle);

  // Assert
  await expect.poll(() => documentChanges).toEqual(["Hello, World!"]);
});
