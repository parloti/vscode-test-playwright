import type {
  ElectronApplication,
  PlaywrightWorkerArgs,
  TestInfo,
} from "@playwright/test";

import * as cp from "node:child_process";
import * as fs from "node:fs";
import path from "node:path";

import type { VSCodeFixtures, VSCodeWorkerOptions } from "./fixture-types";

import { resolveInjectedExtensionTestsPath } from "./electron-entry";
import { configureUserSettings } from "./user-settings";
import {
  getAvailablePort,
  getTraceMode,
  shouldCaptureTrace,
  startContextTracing,
  vscodeTestServerPromises,
  waitForLine,
} from "./utils";

interface ElectronAppFixtureArgs {
  _vscodeInstall: { cachePath: string; installPath: string };
  baseDir: string;
  extensionDevelopmentPath?: string | string[] | undefined;
  extensionsDir?: string | undefined;
  playwright: PlaywrightWorkerArgs["playwright"];
  trace: Parameters<typeof getTraceMode>[0];
  userDataDir?: string | undefined;
  userSettings?: Record<string, unknown> | undefined;
  vscodeArgs?: string[] | undefined;
  vscodeEnv?: Record<string, string | undefined> | undefined;
  vscodeTrace: VSCodeWorkerOptions["vscodeTrace"];
}

/**
 * Launch VS Code and keep its browser alive for the fixture's lifetime.
 * @param root0 Fixture values used to configure and launch VS Code.
 * @param root0._vscodeInstall The cached VS Code installation for this worker.
 * @param root0.baseDir The workspace directory opened by VS Code.
 * @param root0.extensionDevelopmentPath The extension source directory, when set.
 * @param root0.extensionsDir The directory used to install extensions, when set.
 * @param root0.playwright Playwright's browser launcher.
 * @param root0.trace The Playwright trace mode.
 * @param root0.userDataDir The VS Code user data directory, when set.
 * @param root0.userSettings Additional user-level VS Code settings.
 * @param root0.vscodeArgs Additional command-line arguments for VS Code.
 * @param root0.vscodeEnv Additional environment variables for VS Code.
 * @param root0.vscodeTrace The trace options for the VS Code browser context.
 * @param use The callback that receives the launched Electron application.
 * @param testInfo Playwright metadata for the current test.
 * @returns A promise that resolves when the fixture has finished.
 * @example Use the fixture in a Playwright test:
 * ```ts
 * test("opens VS Code", async ({ electronApp }) => {
 *   await electronApp.firstWindow();
 * });
 * ```
 */
async function startElectronApp(
  {
    _vscodeInstall,
    baseDir,
    extensionDevelopmentPath,
    extensionsDir,
    playwright,
    trace,
    userDataDir,
    userSettings,
    vscodeArgs,
    vscodeEnv,
    vscodeTrace,
  }: ElectronAppFixtureArgs,
  use: (electronApp: ElectronApplication) => Promise<void>,
  testInfo: TestInfo,
) {
  const { cachePath, installPath } = _vscodeInstall;

  const environment = Object.fromEntries(
    Object.entries(process.env).filter(
      ([property]) =>
        !/^vscode_/i.test(property) && property !== "ELECTRON_RUN_AS_NODE",
    ),
  );
  Object.assign(environment, vscodeEnv ?? {});
  delete environment["ELECTRON_RUN_AS_NODE"];
  const extensionTestsPath = await resolveInjectedExtensionTestsPath(cachePath);
  const runtimeUserDataDir =
    userDataDir ??
    path.join(
      cachePath,
      "user-data",
      `test-${String(testInfo.workerIndex)}-${String(testInfo.repeatEachIndex)}-${String(testInfo.retry)}-${String(Date.now())}`,
    );
  await fs.promises.mkdir(runtimeUserDataDir, { recursive: true });
  await configureUserSettings(runtimeUserDataDir, userSettings);
  const remoteDebuggingPort = await getAvailablePort();
  console.log(
    `[VSCODE-TEST] Launching VS Code with executable: ${installPath}`,
  );

  const launchArgs = [
    `--remote-debugging-port=${String(remoteDebuggingPort)}`,
    "--no-sandbox",
    "--disable-gpu-sandbox",
    "--disable-updates",
    "--skip-welcome",
    "--skip-release-notes",
    "--no-cached-data",
    "--disable-workspace-trust",
    ...(vscodeArgs ?? []),
    ...(typeof extensionDevelopmentPath === "string"
      ? [extensionDevelopmentPath]
      : (extensionDevelopmentPath ?? [])
    ).map((extensionPath) => `--extensionDevelopmentPath=${extensionPath}`),
    `--extensionTestsPath=${extensionTestsPath}`,
    `--extensions-dir=${extensionsDir ?? path.join(cachePath, "extensions")}`,
    `--user-data-dir=${runtimeUserDataDir}`,
    baseDir,
  ];

  const vscodeProcess = cp.spawn(installPath, launchArgs, {
    env: environment,
    stdio: "pipe",
    windowsHide: true,
  });
  vscodeProcess.stdout.pipe(process.stdout);
  vscodeProcess.stderr.pipe(process.stderr);
  vscodeProcess.stdout.resume();
  const exited = new Promise<void>((resolve) => {
    vscodeProcess.once("exit", () => {
      resolve();
    });
  });
  const serverPromise = waitForLine(
    vscodeProcess,
    /^VSCodeTestServer listening on (http:\/\/.*)$/,
  );
  vscodeTestServerPromises.set(vscodeProcess, serverPromise);
  const startupTimeout = setTimeout(() => vscodeProcess.kill(), 30_000);
  try {
    await serverPromise;
  } finally {
    clearTimeout(startupTimeout);
  }

  let browser;
  try {
    browser = await playwright.chromium.connectOverCDP(
      `http://127.0.0.1:${String(remoteDebuggingPort)}`,
    );
  } catch (error) {
    vscodeProcess.kill();
    throw error;
  }
  const browserContext = browser.contexts()[0];
  if (!browserContext) {
    await browser.close();
    vscodeProcess.kill();
    throw new Error("VS Code browser context is unavailable");
  }

  const electronApp = {
    close: async () => {
      try {
        await browser.close();
      } finally {
        vscodeProcess.kill();
        await exited;
      }
    },
    context: () => browserContext,
    firstWindow: async () => {
      const [page] = browserContext.pages();
      return page ?? (await browserContext.waitForEvent("page"));
    },
    process: () => vscodeProcess,
  } as unknown as ElectronApplication;

  const traceMode = getTraceMode(vscodeTrace);
  const captureTrace = shouldCaptureTrace(traceMode, testInfo);
  const attachTrace =
    typeof vscodeTrace === "string" || vscodeTrace.attachments !== false;
  const context = electronApp.context();
  let traceStarted = false;
  try {
    if (captureTrace) {
      const screenshots =
        typeof vscodeTrace === "string" ? true : vscodeTrace.screenshots;
      const snapshots =
        typeof vscodeTrace === "string" ? true : vscodeTrace.snapshots;
      const sources =
        typeof vscodeTrace === "string" ? undefined : vscodeTrace.sources;
      const tracingOptions: Parameters<typeof context.tracing.start>[0] = {
        title: testInfo.title,
      };
      if (screenshots !== undefined) tracingOptions.screenshots = screenshots;
      if (snapshots !== undefined) tracingOptions.snapshots = snapshots;
      if (sources !== undefined) tracingOptions.sources = sources;
      traceStarted = await startContextTracing(context, tracingOptions);
    }

    await use(electronApp);
  } finally {
    try {
      if (traceStarted) {
        const testFailed = testInfo.status !== testInfo.expectedStatus;
        const shouldAbandonTrace =
          !testFailed &&
          (traceMode === "retain-on-failure" ||
            traceMode === "retain-on-first-failure");
        if (!shouldAbandonTrace) {
          const traceName =
            getTraceMode(trace) === "off" ? "trace" : "vscode-trace";
          const tracePath = testInfo.outputPath(`${traceName}.zip`);
          try {
            await context.tracing.stop({ path: tracePath });
            if (attachTrace) {
              testInfo.attachments.push({
                contentType: "application/zip",
                name: traceName,
                path: tracePath,
              });
            }
          } catch {
            /* empty */
          }
        }
      }
    } finally {
      try {
        await electronApp.close();
      } finally {
        const logPath = path.join(runtimeUserDataDir, "logs");
        if (fs.existsSync(logPath)) {
          const logOutputPath = testInfo.outputPath("vscode-logs");
          await fs.promises.cp(logPath, logOutputPath, { recursive: true });
        }
      }
    }
  }
}

export const electronAppFixtures: VSCodeFixtures = {
  electronApp: [
    async (
      {
        _vscodeInstall,
        baseDir,
        extensionDevelopmentPath,
        extensionsDir,
        playwright,
        trace,
        userDataDir,
        userSettings,
        vscodeArgs,
        vscodeEnv,
        vscodeTrace,
      },
      use,
      testInfo,
    ) => {
      await startElectronApp(
        {
          _vscodeInstall,
          baseDir,
          extensionDevelopmentPath,
          extensionsDir,
          playwright,
          trace,
          userDataDir,
          userSettings,
          vscodeArgs,
          vscodeEnv,
          vscodeTrace,
        },
        use,
        testInfo,
      );
    },
    { timeout: 0 },
  ],

  extensionDevelopmentPath: [undefined, { option: true }],
  userSettings: [undefined, { option: true }],
  vscodeArgs: [undefined, { option: true }],
  vscodeEnv: [undefined, { option: true }],
};
