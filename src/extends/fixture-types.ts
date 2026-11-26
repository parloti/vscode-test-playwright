import type {
  ElectronApplication,
  Fixtures,
  Page,
  PlaywrightTestArgs,
  PlaywrightTestOptions,
  PlaywrightWorkerArgs,
  PlaywrightWorkerOptions,
  TraceMode,
} from "@playwright/test";

import type {
  ObjectHandle,
  VSCode,
  VSCodeEvaluator,
  VSCodeFunctionOn,
  VSCodeHandle,
} from "../vscode-handle";

export type VSCodeFixtures = Fixtures<
  VSCodeTestFixtureTypes,
  VSCodeWorkerFixtureTypes,
  PlaywrightTestArgs & PlaywrightTestOptions,
  PlaywrightWorkerArgs & PlaywrightWorkerOptions
>;

export interface VSCodeTestFixtureTypes extends VSCodeTestOptions {
  /**
   * Enables the Playwright recorder inside the VS Code browser context.
   * The fixture value is `undefined`; its presence triggers recorder setup.
   * @internal
   */
  _enableRecorder: undefined;

  /**
   * WebSocket-backed evaluator that proxies calls into the running VS Code instance.
   * Used to implement the `evaluateInVSCode` fixtures.
   * @internal
   */
  _evaluator: VSCodeEvaluator;

  /**
   * Root object handle for the VS Code API object exposed to evaluated callbacks.
   * Used to implement the `evaluateInVSCode` fixtures.
   * @internal
   */
  _vscodeHandle: ObjectHandle;

  /** The launched VS Code instance, exposed as a Playwright `ElectronApplication`. */
  electronApp: ElectronApplication;

  /**
   * Evaluate a callback inside the VS Code process and return a handle to its result.
   * Returned handles are released automatically when the test finishes.
   */
  evaluateHandleInVSCode<R>(
    vscodeFunction: VSCodeFunctionOn<VSCode, void, R>,
  ): Promise<VSCodeHandle<R>>;

  /**
   * Evaluate a callback inside the VS Code process and return a handle to its result.
   * Returned handles are released automatically when the test finishes.
   */
  evaluateHandleInVSCode<R, Argument>(
    vscodeFunction: VSCodeFunctionOn<VSCode, Argument, R>,
    argument: Argument,
  ): Promise<VSCodeHandle<R>>;

  /** Evaluate a callback inside the VS Code process and return its result. */
  evaluateInVSCode<R>(
    vscodeFunction: VSCodeFunctionOn<VSCode, void, R>,
  ): Promise<R>;

  /** Evaluate a callback inside the VS Code process and return its result. */
  evaluateInVSCode<R, Argument>(
    vscodeFunction: VSCodeFunctionOn<VSCode, Argument, R>,
    argument: Argument,
  ): Promise<R>;

  /** The first VS Code window, exposed as a Playwright `Page`. */
  workbox: Page;
}

export interface VSCodeTestOptions {
  baseDir: string;

  /**
   * Extension development directories to load. Multiple directories are useful
   * when the extension under test depends on another local development extension.
   */
  extensionDevelopmentPath?: string | string[];

  /** User-level VS Code settings merged into the temporary profile. */
  userSettings?: Record<string, unknown>;

  /** Additional command-line arguments passed to the VS Code executable. */
  vscodeArgs?: string[];

  /** Additional environment variables passed to the VS Code process. */
  vscodeEnv?: Record<string, string | undefined>;
}

export interface VSCodeWorkerFixtureTypes extends VSCodeWorkerOptions {
  /**
   * Creates a temporary directory for the worker.
   * Used to provision `baseDir` and the VS Code install cache.
   * @internal
   */
  _createTempDir: () => Promise<string>;

  /**
   * The VS Code installation downloaded for this worker.
   * `cachePath` backs per-test temp dirs; `installPath` is the executable used to launch VS Code.
   * @internal
   */
  _vscodeInstall: { cachePath: string; installPath: string };
}

export interface VSCodeWorkerOptions {
  /** Extension IDs or VSIX paths to install for each worker. */
  extensions?: string | string[];

  /**
   * Extensions directory used by VS Code. Defaults to a temporary worker
   * directory.
   */
  extensionsDir?: string;

  /**
   * User data directory used by VS Code. Defaults to a temporary test
   * directory.
   */
  userDataDir?: string;

  /**
   * Maximum time in milliseconds to connect or wait for an API request. Set to
   * 0 to disable.
   */
  vscodeRpcTimeout: number;

  vscodeTrace:
    | TraceMode
    | {
        attachments?: boolean;

        mode: TraceMode;

        screenshots?: boolean;

        snapshots?: boolean;

        sources?: boolean;
      };

  vscodeVersion: string;
}
