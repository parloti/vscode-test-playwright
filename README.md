# VS Code Tests for Playwright

This module allows running VS Code extension tests with [playwright](https://github.com/microsoft/playwright/).
It allows both VS Code API and UI to be tested simultaneously by combining:

- [@vscode/test-electron](https://code.visualstudio.com/api/working-with-extensions/testing-extension#advanced-setup-your-own-runner) with a custom runner that exposes a server that allows evaluating code inside VS Code
- [@playwright/test](https://playwright.dev/docs/writing-tests) that launches VSCode electron app and allows interactions with VS Code UI using VSCode, as well as evaluating functions in VS Code context

> **Note:** Not to be confused with [Playwright Test for VS Code](https://github.com/microsoft/playwright-vscode).

## Example

The repository contains a working [end-to-end test suite](https://github.com/parloti/vscode-test-playwright/tree/main/tests/e2e) and [sample extension](https://github.com/parloti/vscode-test-playwright/tree/main/tests/extension).

## Core Features

- Unified Test Runner:
  - Integrates Playwright Test and VSCode extension tests into a single test suite
  - Easy setup for running and debugging tests.
- VSCode UI Automation:
  - Enables direct interaction with VSCode UI elements using Playwright selectors.
  - Supports common actions like clicking buttons, typing text, and navigating menus.
- VSCode API Calls:
  - Allows programmatic interaction with VSCode APIs to simulate user actions or access internal state.
- Trace Generation:
  - Captures screenshots and DOM snapshots for the VS Code window.
  - Adds trace archives to the Playwright report, where they can be opened in the [Playwright Trace Viewer](https://trace.playwright.dev/).

- Inspector / Codegen (Experimental)
  - Visualize and interact with VSCode UI elements in real time, and automatically generate Playwright code snippets for efficient test creation.

## Quick Start

- Install Node.js 22.12 or newer, `@playwright/test`, `@types/vscode`, and `@codeperfect/vscode-test-playwright`.

```bash
npm install --save-dev @playwright/test@latest @types/vscode@latest @codeperfect/vscode-test-playwright@latest
```

Choose an `@types/vscode` version that matches the VS Code API version you are testing against. Extension projects that already depend on `@types/vscode` can keep their existing version.

- Edit `playwright.config.ts`:

```ts
import type {
  VSCodeTestOptions,
  VSCodeWorkerOptions,
} from "@codeperfect/vscode-test-playwright";
import { defineConfig } from "@playwright/test";
import path from "node:path";

const projectRoot = process.cwd();

export default defineConfig<VSCodeTestOptions, VSCodeWorkerOptions>({
  testDir: path.join(projectRoot, "tests", "e2e"),
  testMatch: "**/*.e2e.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: "html",
  use: {
    // Directory containing the extension's package.json
    extensionDevelopmentPath: projectRoot,
    vscodeTrace: "on",
  },
  projects: [{ name: "stable", use: { vscodeVersion: "stable" } }],
});
```

- create a test file `tests/e2e/basic.e2e.ts`:

```ts
import { expect, test } from "@codeperfect/vscode-test-playwright";

test("should show a message", async ({ workbox, evaluateInVSCode }) => {
  await evaluateInVSCode((vscode) => {
    vscode.window.showInformationMessage("Hello, World!");
  });

  const notification = workbox
    .locator(".notification-list-item")
    .filter({ hasText: "Hello, World!" });
  await expect(notification).toContainText("Hello, World!");
});
```

- run it:

```bash
npx playwright test
```

The generated Playwright report includes VS Code traces, which help diagnose locator and UI failures.

## Development

- `npm run e2e` runs the tests against TypeScript source.
- `npm run build` produces the package used for publishing.

## Recording a test

> **Note:** This is an experimental feature.

It's possible to record actions on VS Code using Playwright's `codegen`. To launch it, simply add the `_enableRecorder` fixture to your test:

```ts
test("create file", async ({ page, _enableRecorder }) => {});
```

## API

The following [fixtures](https://playwright.dev/docs/test-fixtures#creating-a-fixture) are available:

### `evaluateInVSCode`

Receives and evaluates a function in the context of VS Code. It has access to `vscode`, as in `import * as vscode from 'vscode';`.
The callback is serialized and evaluated in the VS Code process, so it cannot capture variables from the test process. Pass data through the second argument or use a handle for VS Code objects.
So, for instance, it's possible to execute a command:

```ts
test("execute command", async ({ evaluateInVSCode }) => {
  await evaluateInVSCode((vscode) =>
    vscode.commands.executeCommand(
      "vscode.open",
      vscode.Uri.file("/some/path/to/folder"),
    ),
  );
});
```

It's also possible to pass a [serializable](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify#description) or handle argument, and return a serializable value, either as a promise or not:

```ts
test("ensure editor is open", async ({ evaluateInVSCode }) => {
  const openUris = await evaluateInVSCode(async (vscode, path) => {
    await vscode.commands.executeCommand("vscode.open", vscode.Uri.parse(path));
    return vscode.window.visibleTextEditors.map((e) =>
      e.document.uri.toString(),
    );
  }, "untitled:/empty.txt");
  expect(openUris).toEqual(["untitled:/empty.txt"]);
});
```

### `evaluateHandleInVSCode`

Similar to `evaluateInVSCode`, but it returns a reference to a complex VS Code object so later interactions can use the same object.

It's the equivalent of playwright's [evaluateHandle](https://playwright.dev/docs/api/class-page#page-evaluate-handle), but instead of representing object in a browser page, it represents objects in VS Code context.

For instance, here's an example where we get as editor handle and then write text into it:

```ts
test("write text into new document", async ({
  evaluateHandleInVSCode,
  evaluateInVSCode,
}) => {
  const editorHandle = await evaluateHandleInVSCode(async (vscode, path) => {
    return await vscode.window.showTextDocument(vscode.Uri.parse(path));
  }, "untitled:/hello.txt");

  await evaluateInVSCode(async (vscode, editor) => {
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(0, 0), "Hello, World!"),
    );
  }, editorHandle);

  const text = await editorHandle.evaluate((editor) =>
    editor.document.getText(),
  );

  expect(text).toBe(`Hello, World!`);
});
```

Notice that we can use `evaluate` function on a handle directly:

```ts
await editorHandle.evaluate((editor) => editor.document.getText());
```

All handles obtained with `evaluateHandleInVSCode` are released after each test.
Nevertheless, it's possible to release an handle explicitly with:

```ts
await editorHandle.release();
```

This ensures the reference is released on VS Code side, so that VS Code can eventually clean its resources.
Future evaluations using a released handle will fail.

For disposable handles, it's also possible to dispose on release:

```ts
await disposableHandle.release({ dispose: true });
```

> **Note:** Implicit handle release after each test won't dispose its references, so release with dispose must be explicit.

### `EventEmitter` handles

An `EventEmitter` handle allows adding and removing local listeners that are triggered by remote events.
Events should be [serializable](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify#description), so it's better to wrap built-in VS Code events before returning them.

An example:

```ts
test("listen to document changes", async ({
  evaluateHandleInVSCode,
  evaluateInVSCode,
}) => {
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

  await evaluateInVSCode(async (vscode, editor) => {
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(0, 0), "Hello, World!"),
    );
  }, editorHandle);

  await expect.poll(() => documentChanges).toEqual(["Hello, World!"]);
});
```

### VS Code profile and launch options

`baseDir` is the workspace opened by VS Code. It defaults to a fresh temporary directory for each test.

`extensionDevelopmentPath` accepts one path or an array of local extension paths. Use an array when the extension under test depends on another local development extension. `extensions` installs one or more Marketplace extension IDs or local VSIX paths for each worker.

`extensionsDir` and `userDataDir` let you provide persistent profile directories. They are worker-scoped and reused by tests in that worker. Leave them unset for temporary, isolated directories. If you set them while running multiple workers, use a distinct directory per worker.

`vscodeVersion` selects the VS Code release, and defaults to `"stable"`. It also accepts an exact version supported by `@vscode/test-electron`.
Downloaded VS Code builds are cached under `temp/.vscode-test` and reused by workers for the same version and platform.

`userSettings` merges user-level settings into the profile. The harness defaults `window.menuStyle` to `"custom"` so context menus render inside the page and can be driven by Playwright. Override it with `userSettings: { "window.menuStyle": "native" }` when needed.

`vscodeArgs` adds command-line arguments, and `vscodeEnv` adds environment variables to the VS Code process. `vscodeRpcTimeout` sets the connection and per-request timeout in milliseconds. It defaults to 30 seconds; `0` disables the timeout.

`vscodeTrace` accepts a Playwright trace mode string or an options object. The object supports `mode`, `screenshots`, `snapshots`, and `sources`. Set `attachments: false` to write the trace file without attaching it to the Playwright report.

For example, add these options to `use` in the Playwright config:

```ts
use: {
  baseDir: path.resolve("tests/fixtures/workspace"),
  extensionDevelopmentPath: ["./extension", "./extension-dependency"],
  extensions: ["publisher.marketplace-extension", "./artifacts/tool.vsix"],
  userSettings: { "editor.fontSize": 16 },
  vscodeArgs: ["--disable-gpu"],
  vscodeEnv: { EXTENSION_TEST_MODE: "1" },
  vscodeRpcTimeout: 30_000,
  vscodeTrace: { mode: "retain-on-failure" },
},
projects: [
  { name: "stable", use: { vscodeVersion: "stable" } },
  { name: "insiders", use: { vscodeVersion: "insiders" } },
],
```

### Multiple VS Code windows

The `workbox` fixture is the first VS Code window. To interact with additional windows, use `electronApp.context().pages()` to inspect open windows or subscribe to the context's `page` event before an action that opens another window.

## Test Strategy

- Unit tests live side-by-side with their source files as `src/**/*.spec.ts`; shared test-only helpers live under `src/**/__tests__/`. Run unit tests with `npm test` (Vitest).
- End-to-end tests: stored in `tests/e2e/**/*.e2e.ts`, executed with `npm run e2e` (Playwright), and rely exclusively on the public API.

Playwright is the e2e runner because it can drive VS Code UI/Electron workflows directly. Vitest runs the separated unit test suite.

## Acknowledgements

This project is based on [Rui Figueira's original repository](https://github.com/ruifigueira/vscode-test-playwright). Thanks to the authors of these forks for sharing ideas that informed features adapted here:

- [greglamb](https://github.com/greglamb/vscode-test-playwright) for multiple development extension paths, profile settings, and tracing improvements.
- [mshanemc](https://github.com/mshanemc/vscode-test-playwright) and [YamazakiYasuhiro](https://github.com/YamazakiYasuhiro/vscode-test-playwright) for extension directory handling.
- [rohitsanj](https://github.com/rohitsanj/vscode-test-playwright) and [greglamb](https://github.com/greglamb/vscode-test-playwright) for Windows CLI launch handling.

## License

Apache License 2.0. See [LICENSE](LICENSE).
