import type { TestInfo } from "@playwright/test";

import * as cp from "node:child_process";
import * as fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  cleanupTemporaryDirectories,
  makeTemporaryDirectory,
  runElectronFixture,
} from "./__tests__";
import { test } from "./fixtures";

vi.mock(import("node:readline"));
vi.mock(import("node:child_process"), async (importOriginal) => ({
  ...(await importOriginal()),
  spawn: vi.fn(),
}));
vi.mock(import("node:fs"), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, existsSync: vi.fn(actual.existsSync) };
});
vi.mock(import("node:net"), async (importOriginal) => ({
  ...(await importOriginal()),
  createServer: vi.fn(),
}));
vi.mock(import("@vscode/test-electron"), () => ({
  downloadAndUnzipVSCode: vi.fn(),
  resolveCliArgsFromVSCodeExecutablePath: vi.fn(),
}));

afterEach(async () => {
  await cleanupTemporaryDirectories();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("electronApp fixture", () => {
  it("launches VS Code with a cleaned environment and closes its browser", async () => {
    vi.stubEnv("VSCODE_TEST_SETTING", "remove-me");
    vi.stubEnv("ELECTRON_RUN_AS_NODE", "1");
    const dataDirectory = await makeTemporaryDirectory();
    const launch = await runElectronFixture({
      fixtureOverrides: {
        extensionDevelopmentPath: ["extension-source", "dependency-source"],
        extensionsDir: "extensions-folder",
        userDataDir: dataDirectory,
      },
      use: async (app) => {
        expect(await app.firstWindow()).toEqual({ id: "page" });
        expect(app.context().tracing).toBeDefined();
      },
    });

    const spawnCall = vi.mocked(cp.spawn).mock.calls[0];
    if (!spawnCall) throw new Error("Expected VS Code to spawn a process");
    const args = spawnCall[1];
    const spawnOptions = spawnCall[2];
    expect(args).toContain("--extensionDevelopmentPath=extension-source");
    expect(args).toContain("--extensionDevelopmentPath=dependency-source");
    expect(args).toContain("--extensions-dir=extensions-folder");
    expect(args).toContain(`--user-data-dir=${dataDirectory}`);
    expect(args[0]).toMatch(/^--remote-debugging-port=\d+$/);
    expect(spawnOptions.env).not.toHaveProperty("VSCODE_TEST_SETTING");
    expect(spawnOptions.env).not.toHaveProperty("ELECTRON_RUN_AS_NODE");
    expect(launch.child.stdout.resume).toHaveBeenCalledOnce();
    expect(launch.browser.close).toHaveBeenCalledOnce();
    expect(launch.child.kill).toHaveBeenCalledOnce();
  });

  it("supports the compiled entry, captures traces, and attaches VS Code logs", async () => {
    const explicitUserDataDir = await makeTemporaryDirectory();
    const tracing = { start: vi.fn(), stop: vi.fn() };
    const browserContext = {
      pages: vi.fn(() => [{ id: "existing-page" }]),
      tracing,
      waitForEvent: vi.fn(),
    };
    let outputDirectory = "";
    vi.spyOn(test, "info").mockReturnValue({
      outputPath: (name: string) => path.join(process.cwd(), name),
    } as unknown as TestInfo);
    const launched = await runElectronFixture({
      browserContext,
      entry: "compiled",
      fixtureOverrides: {
        trace: "retain-on-failure",
        userDataDir: explicitUserDataDir,
        vscodeTrace: {
          mode: "on",
          screenshots: false,
          snapshots: { dom: true, screen: false },
        },
      },
      infoOverrides: { expectedStatus: "passed", status: "failed" },
      use: async (app, root) => {
        outputDirectory = root;
        expect(await app.firstWindow()).toEqual({ id: "existing-page" });
        await fs.promises.mkdir(path.join(explicitUserDataDir, "logs"), {
          recursive: true,
        });
        await fs.promises.writeFile(
          path.join(explicitUserDataDir, "logs", "main.log"),
          "log",
        );
      },
    });

    expect(tracing.start).toHaveBeenCalledWith({
      screenshots: false,
      snapshots: { dom: true, screen: false },
      title: "fixture test",
    });
    expect(tracing.stop).toHaveBeenCalledWith({
      path: path.join(outputDirectory, "vscode-trace.zip"),
    });
    expect(launched.testInfo.attachments).toContainEqual({
      contentType: "application/zip",
      name: "vscode-trace",
      path: path.join(outputDirectory, "vscode-trace.zip"),
    });
    await expect(
      fs.promises.readFile(
        path.join(outputDirectory, "vscode-logs", "main.log"),
        "utf8",
      ),
    ).resolves.toBe("log");
  });

  it("uses trace defaults and suppresses trace-stop failures", async () => {
    const tracing = {
      start: vi.fn(),
      stop: vi.fn(() => Promise.reject(new Error("context already closed"))),
    };
    const launched = await runElectronFixture({
      browserContext: {
        pages: vi.fn(() => []),
        tracing,
        waitForEvent: vi.fn(),
      },
      fixtureOverrides: { trace: "off", vscodeTrace: "on" },
    });

    expect(tracing.start).toHaveBeenCalledWith({
      screenshots: true,
      snapshots: true,
      title: "fixture test",
    });
    expect(tracing.stop).toHaveBeenCalledWith({
      path: path.join(launched.root, "trace.zip"),
    });
    expect(launched.testInfo.attachments).toHaveLength(0);
  });

  it("leaves unspecified trace settings at their Playwright defaults", async () => {
    const tracing = { start: vi.fn(), stop: vi.fn() };

    await runElectronFixture({
      browserContext: {
        pages: vi.fn(() => []),
        tracing,
        waitForEvent: vi.fn(),
      },
      fixtureOverrides: { vscodeTrace: { mode: "on" } },
    });

    expect(tracing.start).toHaveBeenCalledWith({ title: "fixture test" });
  });

  it("continues when tracing was already started externally", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => void 0);
    const tracing = {
      start: vi.fn(() =>
        Promise.reject(
          new Error("tracing.start: Tracing has been already started"),
        ),
      ),
      stop: vi.fn(),
    };
    let fixtureUsed = false;

    await runElectronFixture({
      browserContext: {
        pages: vi.fn(() => []),
        tracing,
        waitForEvent: vi.fn(),
      },
      fixtureOverrides: { vscodeTrace: "on" },
      use: () => {
        fixtureUsed = true;
      },
    });

    expect(fixtureUsed).toBe(true);
    expect(tracing.stop).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("already started"),
    );
  });

  it("rethrows tracing start failures unrelated to an active trace", async () => {
    const tracing = {
      start: vi.fn(() => Promise.reject(new Error("CDP connection lost"))),
      stop: vi.fn(),
    };

    await expect(
      runElectronFixture({
        browserContext: {
          pages: vi.fn(() => []),
          tracing,
          waitForEvent: vi.fn(),
        },
        fixtureOverrides: { vscodeTrace: "on" },
      }),
    ).rejects.toThrow("CDP connection lost");
  });

  it("does not save retain traces when the test passes", async () => {
    for (const mode of ["retain-on-failure", "retain-on-first-failure"]) {
      const tracing = { start: vi.fn(), stop: vi.fn() };
      await runElectronFixture({
        browserContext: {
          pages: vi.fn(() => []),
          tracing,
          waitForEvent: vi.fn(),
        },
        fixtureOverrides: { vscodeTrace: { mode } },
      });

      expect(tracing.stop).not.toHaveBeenCalled();
    }
  });

  it("cleans up the process when CDP connection or browser discovery fails", async () => {
    const connectError = new Error("CDP unavailable");
    await expect(runElectronFixture({ connectError })).rejects.toBe(
      connectError,
    );
    const failedConnectionChild = vi.mocked(cp.spawn).mock.results.at(-1)
      ?.value as { kill: ReturnType<typeof vi.fn> };
    expect(failedConnectionChild.kill).toHaveBeenCalledOnce();

    const browserClose = vi.fn();
    await expect(
      runElectronFixture({ browserClose, browserContextUnavailable: true }),
    ).rejects.toThrow("VS Code browser context is unavailable");
    const failedContextChild = vi.mocked(cp.spawn).mock.results.at(-1)
      ?.value as { kill: ReturnType<typeof vi.fn> };
    expect(browserClose).toHaveBeenCalledOnce();
    expect(failedContextChild.kill).toHaveBeenCalledOnce();
  });

  it.each([
    [
      "startup error",
      { startupError: new Error("port listen failed") },
      "port listen failed",
    ],
    [
      "missing address",
      { address: undefined },
      "Could not resolve an available port",
    ],
    [
      "string address",
      { address: "socket" },
      "Could not resolve an available port",
    ],
    [
      "close error",
      { closeError: new Error("port close failed") },
      "port close failed",
    ],
  ])(
    "rejects when allocating a port has a %s",
    async (_label, port, message) => {
      await expect(runElectronFixture({ port })).rejects.toThrow(message);
    },
  );

  it("reports missing injected entries and writes the ESM wrapper", async () => {
    vi.mocked(fs.existsSync).mockReturnValue(false);
    await expect(runElectronFixture({ entry: "missing" })).rejects.toThrow(
      "No extension test entry found.",
    );

    vi.mocked(fs.existsSync).mockReset();
    const compiled = await runElectronFixture({ entry: "compiled" });
    const wrapper = await fs.promises.readFile(
      path.join(compiled.cachePath, "extension-tests.cjs"),
      "utf8",
    );
    expect(wrapper).toContain("await import(");
    expect(wrapper).toContain("mod.run");
  });
});
