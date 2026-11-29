import type {
  BrowserContext,
  PlaywrightWorkerOptions,
  TestInfo,
  TraceMode,
} from "@playwright/test";
import type { EventEmitter } from "node:events";

import * as cp from "node:child_process";
import * as net from "node:net";
import * as readline from "node:readline";

/**
 * Resolve Playwright's retry trace alias to its effective trace mode.
 * @param trace The trace mode configured for the test.
 * @returns The trace mode understood by Playwright Test.
 * @example
 * ```ts
 * getTraceMode("retry-with-trace"); // "on-first-retry"
 * ```
 */
export function getTraceMode(trace: PlaywrightWorkerOptions["trace"]) {
  const traceMode = typeof trace === "string" ? trace : trace.mode;
  return traceMode === "retry-with-trace" ? "on-first-retry" : traceMode;
}

/**
 * Determine whether the current test attempt should capture a trace.
 * @param traceMode The effective trace mode for the test.
 * @param testInfo Playwright metadata for the current test attempt.
 * @returns Whether tracing should be enabled for this attempt.
 * @example
 * ```ts
 * shouldCaptureTrace("on-first-retry", testInfo);
 * ```
 */
export function shouldCaptureTrace(
  traceMode: TraceMode,
  testInfo: Pick<TestInfo, "retry">,
) {
  if (process.env["PW_TEST_DISABLE_TRACING"]) return false;

  if (traceMode === "on" || traceMode === "retain-on-failure") return true;

  if (traceMode === "on-first-retry" && testInfo.retry === 1) return true;

  if (traceMode === "on-all-retries" && testInfo.retry > 0) return true;

  if (traceMode === "retain-on-first-failure" && testInfo.retry === 0)
    return true;

  return false;
}

const TRACING_ALREADY_STARTED = /tracing has been already started/i;
// Warn once per worker process; intentionally not reset between tests.
const externalTracingWarning = { emitted: false };

/**
 * Start tracing on a browser context, tolerating traces owned by Playwright.
 * Playwright Test auto-starts tracing on every browser context — including
 * CDP-connected ones — when `use.trace` is enabled, which makes a second
 * `tracing.start` call fail. When that happens the external trace is left
 * running and this function reports that tracing was not started here.
 * @param context The browser context to trace.
 * @param options Options forwarded to `context.tracing.start`.
 * @returns Whether this call started the trace.
 * @example
 * ```ts
 * const started = await startContextTracing(context, { title: testInfo.title });
 * ```
 */
export async function startContextTracing(
  context: BrowserContext,
  options: Parameters<BrowserContext["tracing"]["start"]>[0],
): Promise<boolean> {
  try {
    await context.tracing.start(options);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!TRACING_ALREADY_STARTED.test(message)) throw error;
    if (!externalTracingWarning.emitted) {
      externalTracingWarning.emitted = true;
      console.warn(
        "[vscode-test-playwright] Tracing was already started on the VS Code " +
          "context (typically by Playwright's `use.trace` option). Skipping " +
          "`vscodeTrace` for this test; Playwright's trace will be attached " +
          "instead. To use `vscodeTrace` options, set `use: { trace: 'off' }` " +
          "in your Playwright config.",
      );
    }
    return false;
  }
}

/**
 * Wait for a child process to write a line matching a regular expression.
 * Adapted from https://github.com/microsoft/playwright/blob/a6b320e36224f70ad04fd520503c230d5956ba66/packages/playwright-core/src/server/electron/electron.ts#L294-L320.
 * @param process The child process whose stderr stream is monitored.
 * @param regex The expression that identifies the expected line.
 * @returns The first match found in the process output.
 * @example
 * ```ts
 * await waitForLine(childProcess, /server ready/);
 * ```
 */
export function waitForLine(
  process: cp.ChildProcess,
  regex: RegExp,
): Promise<RegExpMatchArray> {
  return new Promise((resolve, reject) => {
    const failError = new Error("Process failed to launch!");
    const stderr = process.stderr;
    if (!stderr) {
      reject(failError);
      return;
    }
    const rl = readline.createInterface({ input: stderr });

    const listeners: ReturnType<typeof addEventListener>[] = [];

    /**
     * Resolve the wait when a line matches the expected pattern.
     * @param line A line emitted by the child process.
     * @example
     * ```ts
     * onLine("server ready");
     * ```
     */
    function onLine(line: string) {
      const match = line.match(regex);
      if (!match) return;
      cleanup();
      resolve(match);
    }

    /**
     * Remove listeners installed while waiting for process output.
     * @example
     * ```ts
     * cleanup();
     * ```
     */
    function cleanup() {
      removeEventListeners(listeners);
    }

    try {
      listeners.push(
        addEventListener(rl, "line", onLine),
        addEventListener(rl, "close", reject.bind(undefined, failError)),
        addEventListener(process, "exit", reject.bind(undefined, failError)),
        addEventListener(process, "error", reject),
      );
    } catch (error) {
      cleanup();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/**
 * Register an event listener and retain its details for later removal.
 * @param emitter The event emitter to listen to.
 * @param eventName The event name or symbol to observe.
 * @param handler The callback to invoke for the event.
 * @returns An object containing a function that removes the listener.
 * @example
 * ```ts
 * const registration = addEventListener(emitter, "line", onLine);
 * ```
 */
function addEventListener(
  emitter: EventEmitter,
  eventName: string | symbol,
  handler: (...arguments_: never[]) => void,
) {
  const listener = handler as Parameters<EventEmitter["on"]>[1];
  emitter.on(eventName, listener);
  return { remove: () => emitter.removeListener(eventName, listener) };
}

/**
 * Remove every listener in the supplied registration list and clear it.
 * @param listeners The event listener registrations to remove.
 * @example
 * ```ts
 * removeEventListeners(registrations);
 * ```
 */
function removeEventListeners(listeners: { remove: () => EventEmitter }[]) {
  for (const listener of listeners) listener.remove();
  listeners.length = 0;
}

export const vscodeTestServerPromises = new WeakMap<
  cp.ChildProcess,
  Promise<RegExpMatchArray>
>();

/**
 * Reserve an ephemeral localhost port and return its port number.
 * @returns The available localhost port.
 * @example
 * ```ts
 * const port = await getAvailablePort();
 * ```
 */
export async function getAvailablePort() {
  const server = net.createServer();
  const address = await new Promise<net.AddressInfo>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const serverAddress = server.address();
      if (!serverAddress || typeof serverAddress === "string") {
        reject(new Error("Could not resolve an available port"));
        return;
      }
      server.close((error) => {
        if (error) reject(error);
        else resolve(serverAddress);
      });
    });
  });
  return address.port;
}
