import type { BrowserContext } from "@playwright/test";
import type { EventEmitter } from "node:events";

import * as cp from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import path from "node:path";
import { WebSocket } from "ws";

import type { VSCodeFixtures } from "./fixture-types";

import { VSCodeEvaluator } from "../vscode-handle";
import {
  getTraceMode,
  shouldCaptureTrace,
  vscodeTestServerPromises,
} from "./utils";
import { waitForWebSocketConnection } from "./worker-fixtures-connection";

export const workerFixtures: VSCodeFixtures = {
  _createTempDir: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const temporaryDirectories: string[] = [];
      await use(async () => {
        const temporaryRoot =
          process.platform === "darwin" ? "/tmp" : os.tmpdir();
        const tempDirName = path.join(temporaryRoot, "pwtest-");
        const temporaryDirectory = await fs.promises.mkdtemp(tempDirName);
        const tempDir = await fs.promises.realpath(temporaryDirectory);
        await fs.promises.mkdir(tempDir, { recursive: true });
        temporaryDirectories.push(tempDir);
        return tempDir;
      });
      await Promise.all(
        temporaryDirectories.map(async (tempDir) => {
          try {
            await fs.promises.rm(tempDir, {
              force: true,
              maxRetries: 3,
              recursive: true,
            });
          } catch (error) {
            console.warn(
              `Failed to remove temporary directory ${tempDir}:`,
              error,
            );
          }
        }),
      );
    },
    { scope: "worker", timeout: 0 },
  ],
  _enableRecorder: [
    async ({ context, playwright }, use) => {
      const skip = !!process.env["CI"];
      let closePromise: Promise<void> | undefined;
      if (!skip) {
        const internalContext = context as typeof context & {
          _enableRecorder(options: RecorderOptions): Promise<void>;
        };
        await internalContext._enableRecorder({
          language: "playwright-test",
          mode: "recording",
        });
        const internalPlaywright = playwright as typeof playwright & {
          _toImpl(
            context_: BrowserContext,
          ): Promise<{ recorderAppForTest: EventEmitter }>;
        };
        const contextImpl = await internalPlaywright._toImpl(context);
        closePromise = new Promise((resolve) =>
          contextImpl.recorderAppForTest.once("close", resolve),
        );
      }
      await use(undefined);
      if (closePromise) await closePromise;
    },
    { timeout: 0 },
  ],
  _evaluator: async (
    { electronApp, playwright, vscodeRpcTimeout, vscodeTrace, workbox },
    use,
    testInfo,
  ) => {
    const process = electronApp.process() as cp.ChildProcess | undefined;
    if (!process) {
      throw new Error("Electron process handle is unavailable");
    }
    const serverPromise = vscodeTestServerPromises.get(process);
    if (!serverPromise) {
      throw new Error("VS Code test server startup was not registered");
    }
    const match = await serverPromise;
    const wsUrl = match[1];
    if (!wsUrl) {
      throw new Error("VSCode test server URL was not found in logs");
    }
    const ws = new WebSocket(wsUrl);
    let evaluator: undefined | VSCodeEvaluator;
    try {
      await waitForWebSocketConnection(ws, vscodeRpcTimeout);

      const traceMode = getTraceMode(vscodeTrace);
      let pageImpl: unknown;
      if (shouldCaptureTrace(traceMode, testInfo)) {
        const internalPlaywright = playwright as typeof playwright & {
          _toImpl?: (page: typeof workbox) => Promise<unknown>;
        };
        if (typeof internalPlaywright._toImpl === "function") {
          try {
            pageImpl = await internalPlaywright._toImpl(workbox);
          } catch {
            // Playwright's internal tracing hook is optional and version-dependent.
          }
        }
      }

      evaluator = new VSCodeEvaluator(ws, pageImpl, vscodeRpcTimeout);
      await use(evaluator);
    } finally {
      try {
        await evaluator?.dispose({ releaseHandles: false });
      } finally {
        ws.close();
      }
    }
  },
  _vscodeHandle: async ({ _evaluator }, use) => {
    await use(_evaluator.rootHandle());
  },

  baseDir: [
    async ({ _createTempDir }, use) => {
      await use(await _createTempDir());
    },
    { option: true },
  ],
  context: ({ electronApp }, use) => use(electronApp.context()),

  vscodeRpcTimeout: [30_000, { option: true, scope: "worker" }],

  vscodeTrace: ["off", { option: true, scope: "worker" }],
};

interface RecorderOptions {
  language: "playwright-test";
  mode: "recording";
}
