import type { ElectronApplication } from "@playwright/test";
import type { Mock } from "vitest";

import * as cp from "node:child_process";
import * as fs from "node:fs";
import path from "node:path";
import { vi } from "vitest";

import {
  createChildProcess,
  makeTemporaryDirectory,
  makeTestInfo,
  mockAvailablePort,
  mockReadlineLine,
  mockReadlineMatch,
  prepareElectronFixture,
  runFixture,
} from "./fixture-test-utils";

interface BrowserContextDouble {
  pages: Mock;

  tracing: {
    start: Mock;

    stop: Mock;
  };

  waitForEvent: Mock;
}

interface ElectronFixtureOptions {
  browserClose?: Mock;
  browserContext?: BrowserContextDouble;
  browserContextUnavailable?: boolean;
  connectError?: Error;
  entry?: "compiled" | "missing";
  fixtureOverrides?: Record<string, unknown>;
  infoOverrides?: Record<string, unknown>;
  lineMatch?: RegExpMatchArray;
  port?: Parameters<typeof mockAvailablePort>[0];
  use?: (value: ElectronApplication, root: string) => Promise<void> | void;
}

/**
 * Run the Electron fixture with temporary files and controllable dependencies.
 * @param options Overrides for the browser, process, and fixture inputs.
 * @param options.browserClose Optional spy used as the browser close method.
 * @param options.browserContext Optional browser context supplied to the fixture.
 * @param options.browserContextUnavailable Whether the browser has no contexts.
 * @param options.connectError An error thrown while connecting over CDP.
 * @param options.entry The injected entry point to create or omit.
 * @param options.fixtureOverrides Fixture values that replace the defaults.
 * @param options.infoOverrides Test metadata that replaces the defaults.
 * @param options.lineMatch The output match emitted by the mocked process.
 * @param options.port Options used to configure the mock server.
 * @param options.use A callback invoked with the fixture value and root path.
 * @returns The fixture value and test resources captured during setup.
 * @example
 * ```ts
 * const result = await runElectronFixture({ entry: "compiled" });
 * ```
 */
export async function runElectronFixture(
  options: ElectronFixtureOptions = {},
): Promise<{
  browser: { close: Mock; contexts: Mock };
  browserContext: BrowserContextDouble;
  cachePath: string;
  captured: ElectronApplication;
  child: ReturnType<typeof createChildProcess>;
  connectOverCDP: Mock;
  page: { id: string };
  root: string;
  testInfo: ReturnType<typeof makeTestInfo>;
}> {
  const root = await makeTemporaryDirectory();
  await prepareElectronFixture(root);
  if (options.entry === "compiled") {
    const actualFs = await vi.importActual<typeof import("node:fs")>("node:fs");
    const sourceEntry = path.resolve(
      import.meta.dirname,
      "..",
      "..",
      "injected",
      "index.ts",
    );
    vi.mocked(fs.existsSync).mockImplementation(
      (candidate) =>
        candidate !== sourceEntry && actualFs.existsSync(candidate),
    );
    await fs.promises.rm(path.join(root, "src"), { recursive: true });
    await fs.promises.mkdir(path.join(root, "dist", "injected"), {
      recursive: true,
    });
    await fs.promises.writeFile(
      path.join(root, "dist", "injected", "index.js"),
      "export const run = async () => void 0;",
    );
  } else if (options.entry === "missing") {
    await fs.promises.rm(path.join(root, "src"), { recursive: true });
  }
  const cachePath = path.join(root, "cache");
  await fs.promises.mkdir(cachePath);

  const child = createChildProcess();
  vi.mocked(cp.spawn).mockReturnValue(child);
  if (options.lineMatch) mockReadlineMatch(options.lineMatch);
  else mockReadlineLine("VSCodeTestServer listening on http://127.0.0.1:43210");
  mockAvailablePort(options.port);

  const page = { id: "page" };
  const browserContext = options.browserContext ?? {
    pages: vi.fn(() => []),
    tracing: { start: vi.fn(), stop: vi.fn() },
    waitForEvent: vi.fn(() => Promise.resolve(page)),
  };
  const browser = {
    close: options.browserClose ?? vi.fn(),
    contexts: vi.fn(() =>
      options.browserContextUnavailable ? [] : [browserContext],
    ),
  };
  const connectOverCDP = vi.fn(() =>
    options.connectError
      ? Promise.reject(options.connectError)
      : Promise.resolve(browser),
  );
  const testInfo = makeTestInfo(root, options.infoOverrides);
  let captured!: ElectronApplication;

  await runFixture(
    "electronApp",
    {
      _vscodeInstall: { cachePath, installPath: "vscode-executable" },
      baseDir: path.join(root, "workspace"),
      extensionDevelopmentPath: undefined,
      extensionsDir: undefined,
      playwright: { chromium: { connectOverCDP } },
      trace: "off",
      userDataDir: undefined,
      vscodeTrace: "off",
      ...options.fixtureOverrides,
    },
    async (value) => {
      captured = value;
      await options.use?.(value, root);
    },
    testInfo,
  );

  return {
    browser,
    browserContext,
    cachePath,
    captured,
    child,
    connectOverCDP,
    page,
    root,
    testInfo,
  };
}
