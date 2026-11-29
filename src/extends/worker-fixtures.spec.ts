import * as fs from "node:fs";
import * as os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { VSCodeEvaluator } from "../vscode-handle";

import {
  cleanupTemporaryDirectories,
  createChildProcess,
  makeTestInfo,
  runElectronFixture,
  runFixture,
  TestEventTarget,
} from "./__tests__";

vi.mock(import("node:readline"));
vi.mock(import("node:child_process"), async (importOriginal) => ({
  ...(await importOriginal()),
  spawn: vi.fn(),
}));
vi.mock(import("node:net"), async (importOriginal) => ({
  ...(await importOriginal()),
  createServer: vi.fn(),
}));
vi.mock(import("@vscode/test-electron"), () => ({
  downloadAndUnzipVSCode: vi.fn(),
  resolveCliArgsFromVSCodeExecutablePath: vi.fn(),
}));
vi.mock(import("ws"), () => {
  class MockWebSocket extends EventTarget {
    static readonly CLOSED = 3;
    static readonly CLOSING = 2;
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;

    close = vi.fn();

    send = vi.fn();

    constructor(readonly url: string) {
      super();
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }

    on(eventName: string, listener: EventListenerOrEventListenerObject) {
      this.addEventListener(eventName, listener);
      return this;
    }

    once(eventName: string, listener: EventListenerOrEventListenerObject) {
      this.addEventListener(eventName, listener, { once: true });
      return this;
    }

    removeListener(
      eventName: string,
      listener: EventListenerOrEventListenerObject,
    ) {
      this.removeEventListener(eventName, listener);
      return this;
    }
  }

  return { WebSocket: MockWebSocket } as unknown as typeof import("ws");
});

afterEach(async () => {
  await cleanupTemporaryDirectories();
  vi.unstubAllEnvs();
});

describe("worker fixtures", () => {
  it("creates reusable real temporary directories", async () => {
    let directory = "";

    await runFixture("_createTempDir", {}, async (factory) => {
      directory = await factory();
      const stats = await fs.promises.stat(directory);
      expect(stats.isDirectory()).toBe(true);
    });

    expect(fs.existsSync(directory)).toBe(false);
  });

  it("uses /tmp as the temporary root on macOS", async () => {
    const descriptor = Object.getOwnPropertyDescriptor(process, "platform");
    const originalMkdtemp = fs.promises.mkdtemp;
    vi.spyOn(fs.promises, "mkdtemp").mockImplementation((prefix: string) => {
      expect(prefix).toBe(path.join("/tmp", "pwtest-"));
      return originalMkdtemp(path.join(os.tmpdir(), "pwtest-"));
    });
    Object.defineProperty(process, "platform", { value: "darwin" });

    try {
      await runFixture("_createTempDir", {}, async (factory) => {
        await factory();
      });
    } finally {
      if (descriptor) Object.defineProperty(process, "platform", descriptor);
    }
  });

  it("warns when a worker temporary directory cannot be removed", async () => {
    const error = new Error("directory is busy");
    let directory = "";
    vi.spyOn(fs.promises, "rm").mockRejectedValueOnce(error);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => void 0);

    await runFixture("_createTempDir", {}, async (factory) => {
      directory = await factory();
    });

    expect(warn).toHaveBeenCalledWith(
      `Failed to remove temporary directory ${directory}:`,
      error,
    );
    await fs.promises.rm(directory, { force: true, recursive: true });
  });

  it("skips the recorder in CI", async () => {
    vi.stubEnv("CI", "true");
    const context = { _enableRecorder: vi.fn() };

    await runFixture("_enableRecorder", { context, playwright: {} }, vi.fn());

    expect(context._enableRecorder).not.toHaveBeenCalled();
  });

  it("waits for the recorder window to close outside CI", async () => {
    vi.stubEnv("CI", "");
    const recorderAppForTest = new TestEventTarget();
    const context = { _enableRecorder: vi.fn() };
    const playwright = {
      _toImpl: vi.fn(() => Promise.resolve({ recorderAppForTest })),
    };

    await runFixture("_enableRecorder", { context, playwright }, () => {
      recorderAppForTest.emit("close");
    });

    expect(context._enableRecorder).toHaveBeenCalledWith({
      language: "playwright-test",
      mode: "recording",
    });
    expect(playwright._toImpl).toHaveBeenCalledWith(context);
  });

  it("supports the event target methods used by the fixture tests", () => {
    const target = new TestEventTarget();
    const listener = vi.fn();

    target.once("ready", listener);
    target.emit("ready", "payload");
    target.emit("ready", "ignored");

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith("payload");
    expect(target.listenerCount("ready")).toBe(0);

    target.removeListener("missing", vi.fn());
    target.removeListener("ready", listener);
    expect(target.listenerCount("ready")).toBe(0);
  });

  it("sets up the evaluator and root handle from the Electron process", async () => {
    const launched = await runElectronFixture();
    const playwright = {
      _toImpl: vi.fn(() => Promise.resolve({ id: "page" })),
    };
    let evaluator!: VSCodeEvaluator;

    await runFixture(
      "_evaluator",
      {
        electronApp: launched.captured,
        playwright,
        vscodeRpcTimeout: 0,
        vscodeTrace: "on",
      },
      (value) => {
        evaluator = value;
      },
      launched.testInfo,
    );
    expect(evaluator).toBeDefined();
    expect(launched.child.stdout.pipe).toHaveBeenCalledWith(process.stdout);
    expect(launched.child.stderr.pipe).toHaveBeenCalledWith(process.stderr);
    expect(playwright._toImpl).toHaveBeenCalledOnce();

    let rootHandle: unknown;
    await runFixture("_vscodeHandle", { _evaluator: evaluator }, (value) => {
      rootHandle = value;
    });
    expect(rootHandle).toBe(evaluator.rootHandle());
  });

  it("skips internal page lookup when Playwright does not expose _toImpl", async () => {
    const launched = await runElectronFixture();

    await runFixture(
      "_evaluator",
      {
        electronApp: launched.captured,
        playwright: {},
        vscodeRpcTimeout: 0,
        vscodeTrace: "on",
      },
      (evaluator) => {
        expect(evaluator).toBeDefined();
      },
      launched.testInfo,
    );
  });

  it("continues when Playwright cannot expose the internal page", async () => {
    const launched = await runElectronFixture();
    const playwright = {
      _toImpl: vi.fn(() => Promise.reject(new Error("page conversion failed"))),
    };

    await expect(
      runFixture(
        "_evaluator",
        {
          electronApp: launched.captured,
          playwright,
          vscodeRpcTimeout: 0,
          vscodeTrace: "on",
        },
        vi.fn(),
        launched.testInfo,
      ),
    ).resolves.toBeUndefined();
  });

  it("reports a missing process or unregistered server startup", async () => {
    await expect(
      runFixture(
        "_evaluator",
        { electronApp: { process: () => void 0 }, vscodeTrace: "off" },
        vi.fn(),
        makeTestInfo("."),
      ),
    ).rejects.toThrow("Electron process handle is unavailable");

    await expect(
      runFixture(
        "_evaluator",
        {
          electronApp: { process: () => createChildProcess() },
          vscodeTrace: "off",
        },
        vi.fn(),
        makeTestInfo("."),
      ),
    ).rejects.toThrow("VS Code test server startup was not registered");
  });

  it("reports a server banner without a URL", async () => {
    const launched = await runElectronFixture({
      lineMatch: [] as unknown as RegExpMatchArray,
    });

    await expect(
      runFixture(
        "_evaluator",
        { electronApp: launched.captured, vscodeTrace: "off" },
        vi.fn(),
        launched.testInfo,
      ),
    ).rejects.toThrow("VSCode test server URL was not found in logs");
  });

  it("provides baseDir and context fixture values", async () => {
    const baseDir = path.join(os.tmpdir(), "workspace-fixture");
    const context = { id: "browser-context" };
    let defaultBaseDir: unknown;
    let actualContext: unknown;

    await runFixture(
      "baseDir",
      { _createTempDir: vi.fn(() => Promise.resolve(baseDir)) },
      (value) => {
        defaultBaseDir = value;
      },
    );
    await runFixture(
      "context",
      { electronApp: { context: () => context } },
      (value) => {
        actualContext = value;
      },
    );

    expect(defaultBaseDir).toBe(baseDir);
    expect(actualContext).toBe(context);
  });
});
