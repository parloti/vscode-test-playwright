import type { TestInfo } from "@playwright/test";

import * as cp from "node:child_process";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import path from "node:path";
import * as readline from "node:readline";
import { vi } from "vitest";

import * as extendsModule from "../index";
import { TestEventTarget } from "./test-event-target";

const temporaryDirectories: string[] = [];

type FixtureValues = extendsModule.VSCodeTestFixtureTypes &
  extendsModule.VSCodeWorkerFixtureTypes & {
    context: unknown;

    page: unknown;
  };

interface MockPortOptions {
  address?: net.AddressInfo | string | undefined;
  closeError?: Error;
  startupError?: Error;
}

/**
 * Remove temporary directories created by the fixture test helpers.
 * @returns A promise that resolves after all registered directories are removed.
 * @example
 * ```ts
 * await cleanupTemporaryDirectories();
 * ```
 */
export async function cleanupTemporaryDirectories() {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) =>
        fs.promises.rm(directory, { force: true, recursive: true }),
      ),
  );
}

/**
 * Create a child process double with mocked streams and a kill method.
 * @returns The child process test double.
 * @example
 * ```ts
 * const child = createChildProcess();
 * ```
 */
export function createChildProcess() {
  const child = new TestEventTarget() as TestEventTarget & {
    kill: ReturnType<typeof vi.fn>;
    stderr: {
      pipe: ReturnType<typeof vi.fn>;
      resume: ReturnType<typeof vi.fn>;
    };
    stdout: {
      pipe: ReturnType<typeof vi.fn>;
      resume: ReturnType<typeof vi.fn>;
    };
  };

  child.kill = vi.fn(() => (child.emit("exit"), true));
  child.stderr = { pipe: vi.fn(), resume: vi.fn() };
  child.stdout = { pipe: vi.fn(), resume: vi.fn() };

  return child as unknown as cp.ChildProcess & {
    kill: ReturnType<typeof vi.fn>;
    stderr: {
      pipe: ReturnType<typeof vi.fn>;
      resume: ReturnType<typeof vi.fn>;
    };
    stdout: {
      pipe: ReturnType<typeof vi.fn>;
      resume: ReturnType<typeof vi.fn>;
    };
  };
}

/**
 * Create a temporary directory and register it for cleanup.
 * @returns The absolute path to the new temporary directory.
 * @example
 * ```ts
 * const directory = await makeTemporaryDirectory();
 * ```
 */
export async function makeTemporaryDirectory() {
  const directory = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "vscode-test-playwright-"),
  );
  temporaryDirectories.push(directory);
  return directory;
}

/**
 * Create Playwright test metadata with defaults that tests can override.
 * @param root The root directory used to resolve output paths.
 * @param overrides Metadata values that replace the defaults.
 * @returns A test info object containing the supplied metadata.
 * @example
 * ```ts
 * const testInfo = makeTestInfo(root, { retry: 1 });
 * ```
 */
export function makeTestInfo(
  root: string,
  overrides: Record<string, unknown> = {},
): TestInfo {
  return {
    attachments: [] as unknown[],
    expectedStatus: "passed",
    outputPath: vi.fn((name: string) => path.join(root, name)),
    repeatEachIndex: 0,
    retry: 0,
    status: "passed",
    title: "fixture test",
    workerIndex: 0,
    ...overrides,
  } as unknown as TestInfo;
}

/**
 * Replace `net.createServer` with a controllable server test double.
 * @param options Optional address and error behavior for the mock server.
 * @param options.address The address returned by the mock server.
 * @param options.closeError An error passed to the close callback.
 * @param options.startupError An error emitted when the server starts listening.
 * @returns The mock server installed as the `net.createServer` result.
 * @example
 * ```ts
 * const server = mockAvailablePort({ startupError: new Error("bind failed") });
 * ```
 */
export function mockAvailablePort(options?: MockPortOptions) {
  let errorHandler: ((error: Error) => void) | undefined;
  const defaultAddress: net.AddressInfo = {
    address: "127.0.0.1",
    family: "IPv4",
    port: 43_210,
  };
  const server = {
    address: vi.fn(() =>
      options && "address" in options ? options.address : defaultAddress,
    ),
    close: vi.fn((callback: (error?: Error) => void) => {
      callback(options?.closeError);
    }),
    listen: vi.fn((_port: number, _host: string, callback: () => void) => {
      const startupError = options?.startupError;
      if (startupError) {
        queueMicrotask(() => errorHandler?.(startupError));
      } else {
        callback();
      }
    }),
    once: vi.fn((_event: string, handler: (error: Error) => void) => {
      errorHandler = handler;
      return server;
    }),
  } as unknown as net.Server;

  vi.mocked(net.createServer).mockReturnValue(server);
  return server;
}

/**
 * Mock `readline.createInterface` to emit a line asynchronously.
 * @param line The line emitted by the mock interface.
 * @returns The mock readline interface.
 * @example
 * ```ts
 * const input = mockReadlineLine("server ready");
 * ```
 */
export function mockReadlineLine(line: string) {
  const interface_ = new TestEventTarget() as TestEventTarget & {
    close: ReturnType<typeof vi.fn>;
  };
  interface_.close = vi.fn();
  vi.mocked(readline.createInterface).mockImplementation(() => {
    queueMicrotask(() => interface_.emit("line", line));
    return interface_ as unknown as ReturnType<typeof readline.createInterface>;
  });
  return interface_;
}

/**
 * Mock `readline.createInterface` to emit a match object asynchronously.
 * @param match The regular expression match returned by the mock line.
 * @example
 * ```ts
 * mockReadlineMatch(match);
 * ```
 */
export function mockReadlineMatch(match: RegExpMatchArray) {
  const interface_ = new TestEventTarget() as TestEventTarget & {
    close: ReturnType<typeof vi.fn>;
  };
  interface_.close = vi.fn();
  vi.mocked(readline.createInterface).mockImplementation(() => {
    queueMicrotask(() =>
      interface_.emit("line", { match: vi.fn(() => match) }),
    );
    return interface_ as unknown as ReturnType<typeof readline.createInterface>;
  });
}

/**
 * Prepare a temporary workspace with the source entry expected by the fixture.
 * @param root The workspace directory to prepare.
 * @returns A promise that resolves after the fixture files are written.
 * @example
 * ```ts
 * await prepareElectronFixture(root);
 * ```
 */
export async function prepareElectronFixture(root: string) {
  vi.spyOn(process, "cwd").mockReturnValue(root);
  await fs.promises.mkdir(path.join(root, "src", "injected"), {
    recursive: true,
  });
  await fs.promises.writeFile(
    path.join(root, "src", "injected", "index.cjs"),
    "module.exports = {};",
  );
}

/**
 * Read the fixture definitions registered on the exported Playwright test.
 * @returns A map from fixture names to their definitions.
 * @example
 * ```ts
 * const fixtures = registeredFixtures();
 * ```
 */
export function registeredFixtures() {
  const implementation = Object.getOwnPropertySymbols(extendsModule.test)
    .map(
      (symbol): unknown => Reflect.get(extendsModule.test, symbol) as unknown,
    )
    .find(
      (candidate): candidate is { fixtures: unknown[] } =>
        typeof candidate === "object" &&
        !!candidate &&
        "fixtures" in candidate &&
        Array.isArray(candidate.fixtures),
    ) as { fixtures: unknown[] };

  return Object.assign(
    {},
    ...implementation.fixtures
      .filter(
        (fixtureSet): fixtureSet is { fixtures: Record<string, unknown> } =>
          typeof fixtureSet === "object" &&
          !!fixtureSet &&
          "fixtures" in fixtureSet &&
          typeof fixtureSet.fixtures === "object" &&
          !!fixtureSet.fixtures &&
          !Array.isArray(fixtureSet.fixtures),
      )
      .map((fixtureSet) => fixtureSet.fixtures),
  ) as Record<string, unknown>;
}

/**
 * Invoke a Playwright fixture function with the given dependencies and callback.
 * @param name The name of the fixture to invoke.
 * @param dependencies Values supplied as the fixture's dependencies.
 * @param use The callback that receives the fixture value.
 * @param info Optional test or worker metadata passed to the fixture.
 * @returns A promise that resolves when the fixture callback finishes.
 * @example
 * ```ts
 * await runFixture("baseDir", dependencies, async () => void 0);
 * ```
 */
export async function runFixture<Name extends keyof FixtureValues>(
  name: Name,
  dependencies: Record<string, unknown>,
  use: (value: FixtureValues[Name]) => Promise<void> | void,
  info?: unknown,
) {
  const definition: unknown = registeredFixtures()[name];
  const fixture: unknown = Array.isArray(definition)
    ? definition[0]
    : definition;

  await Reflect.apply(
    fixture as (...arguments_: unknown[]) => unknown,
    undefined,
    [dependencies, use, info],
  );
}
