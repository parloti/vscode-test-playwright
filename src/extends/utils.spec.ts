import type { BrowserContext } from "@playwright/test";

import * as cp from "node:child_process";
import * as readline from "node:readline";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TestEventTarget } from "./__tests__";
import {
  getTraceMode,
  shouldCaptureTrace,
  startContextTracing,
  waitForLine,
} from "./utils";

vi.mock(import("node:readline"));

describe(getTraceMode, () => {
  it('should return "on-first-retry" for "retry-with-trace"', () => {
    expect(getTraceMode("retry-with-trace")).toBe("on-first-retry");
  });

  it("should return the provided mode", () => {
    expect(getTraceMode("on")).toBe("on");
    expect(getTraceMode("retain-on-failure")).toBe("retain-on-failure");
    expect(getTraceMode({ mode: "on" })).toBe("on");
  });
});

describe(shouldCaptureTrace, () => {
  const testInfo = { retry: 0 };

  it("should return false if PW_TEST_DISABLE_TRACING is set", () => {
    process.env["PW_TEST_DISABLE_TRACING"] = "true";

    expect(shouldCaptureTrace("on", testInfo)).toBe(false);

    delete process.env["PW_TEST_DISABLE_TRACING"];
  });

  it('should return true for "on"', () => {
    expect(shouldCaptureTrace("on", testInfo)).toBe(true);
  });

  it('should return true for "retain-on-failure" and retry is 0', () => {
    expect(shouldCaptureTrace("retain-on-failure", testInfo)).toBe(true);
  });

  it('should return true for "on-first-retry" and retry is 1', () => {
    testInfo.retry = 1;

    expect(shouldCaptureTrace("on-first-retry", testInfo)).toBe(true);
    expect(shouldCaptureTrace("on-first-retry", { retry: 0 })).toBe(false);
  });

  it('should return true for "on-all-retries" and retry > 0', () => {
    testInfo.retry = 2;

    expect(shouldCaptureTrace("on-all-retries", testInfo)).toBe(true);
    expect(shouldCaptureTrace("on-all-retries", { retry: 0 })).toBe(false);
  });

  it('should only capture "retain-on-first-failure" on the first attempt', () => {
    expect(shouldCaptureTrace("retain-on-first-failure", { retry: 0 })).toBe(
      true,
    );
    expect(shouldCaptureTrace("retain-on-first-failure", { retry: 1 })).toBe(
      false,
    );
    expect(shouldCaptureTrace("retain-on-failure", { retry: 1 })).toBe(true);
  });

  it("should return false for other cases", () => {
    testInfo.retry = 0;

    expect(shouldCaptureTrace("off", testInfo)).toBe(false);
  });
});

/**
 * Build a minimal browser context double for tracing tests.
 * @param start The mocked `tracing.start` implementation.
 * @returns A context-like object accepted by `startContextTracing`.
 * @example
 * ```ts
 * const context = createTracingContext(vi.fn());
 * ```
 */
function createTracingContext(start: ReturnType<typeof vi.fn>) {
  return { tracing: { start } } as unknown as BrowserContext;
}

describe(startContextTracing, () => {
  it("resolves true when tracing starts successfully", async () => {
    const start = vi.fn().mockResolvedValue(undefined);

    await expect(
      startContextTracing(createTracingContext(start), { title: "test" }),
    ).resolves.toBe(true);
    expect(start).toHaveBeenCalledWith({ title: "test" });
  });

  it("returns false and warns once when tracing was already started", async () => {
    const start = vi
      .fn()
      .mockRejectedValue(new Error("Tracing has been already started"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => void 0);
    const context = createTracingContext(start);

    await expect(startContextTracing(context, {})).resolves.toBe(false);
    await expect(startContextTracing(context, {})).resolves.toBe(false);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("Tracing was already started"),
    );
  });

  it("handles non-Error rejections with a matching message", async () => {
    const start = vi.fn().mockRejectedValue("tracing has been already started");
    vi.spyOn(console, "warn").mockImplementation(() => void 0);

    await expect(
      startContextTracing(createTracingContext(start), {}),
    ).resolves.toBe(false);
  });

  it("rethrows unrelated tracing errors", async () => {
    const error = new Error("disk full");
    const start = vi.fn().mockRejectedValue(error);

    await expect(
      startContextTracing(createTracingContext(start), {}),
    ).rejects.toBe(error);
  });
});

describe(waitForLine, () => {
  let childProcess: cp.ChildProcess;

  beforeEach(() => {
    childProcess = new cp.ChildProcess();
    childProcess.stderr = {
      on: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
    } as unknown as NonNullable<cp.ChildProcess["stderr"]>;
    vi.restoreAllMocks();
  });

  it("should resolve with the match when a line matches the regex", async () => {
    const mockRl = {
      close: vi.fn(),
      on: vi.fn((event: string, callback: (...args: unknown[]) => void) => {
        if (event === "line") callback("this is a test line");
      }),
    };

    vi.mocked(readline.createInterface).mockReturnValue(
      mockRl as unknown as ReturnType<typeof readline.createInterface>,
    );

    const result = await waitForLine(childProcess, /test/);

    expect(result[0]).toBe("test");
  });

  it("should reject if the process exits before a match", async () => {
    const mockRl = {
      close: vi.fn(),
      on: vi.fn((event: string, callback: (...args: unknown[]) => void) => {
        if (event === "close") callback();
      }),
    };

    vi.mocked(readline.createInterface).mockReturnValue(
      mockRl as unknown as ReturnType<typeof readline.createInterface>,
    );

    await expect(waitForLine(childProcess, /test/)).rejects.toThrow(
      "Process failed to launch!",
    );
  });

  it("rejects when the process has no stderr stream", async () => {
    const processWithoutStderr = {
      stderr: undefined,
    } as unknown as cp.ChildProcess;

    await expect(waitForLine(processWithoutStderr, /test/)).rejects.toThrow(
      "Process failed to launch!",
    );
    expect(readline.createInterface).not.toHaveBeenCalled();
  });

  it("ignores non-matching output and removes listeners after a match", async () => {
    const interface_ = new TestEventTarget() as TestEventTarget & {
      close: ReturnType<typeof vi.fn>;
    };
    interface_.close = vi.fn();
    vi.mocked(readline.createInterface).mockReturnValue(
      interface_ as unknown as ReturnType<typeof readline.createInterface>,
    );

    const promise = waitForLine(childProcess, /ready/);
    interface_.emit("line", "starting");
    interface_.emit("line", "server ready at localhost");

    const match = await promise;
    expect(match[0]).toBe("ready");
    expect(interface_.listenerCount("line")).toBe(0);
    expect(interface_.listenerCount("close")).toBe(0);
    expect(childProcess.listenerCount("exit")).toBe(0);
    expect(childProcess.listenerCount("error")).toBe(0);
  });

  it("rejects when the process emits an error", async () => {
    const interface_ = new TestEventTarget() as TestEventTarget & {
      close: ReturnType<typeof vi.fn>;
    };
    interface_.close = vi.fn();
    vi.mocked(readline.createInterface).mockReturnValue(
      interface_ as unknown as ReturnType<typeof readline.createInterface>,
    );
    const promise = waitForLine(childProcess, /ready/);
    const error = new Error("spawn failed");

    childProcess.emit("error", error);

    await expect(promise).rejects.toBe(error);
  });

  it("wraps non-Error listener registration failures", async () => {
    vi.mocked(readline.createInterface).mockReturnValue({
      close: vi.fn(),
      on: vi.fn(() => {
        throw "stream exploded" as unknown as Error;
      }),
    } as unknown as ReturnType<typeof readline.createInterface>);

    await expect(waitForLine(childProcess, /ready/)).rejects.toThrow(
      "stream exploded",
    );
  });

  it("preserves Error listener registration failures", async () => {
    vi.mocked(readline.createInterface).mockReturnValue({
      close: vi.fn(),
      on: vi.fn(() => {
        throw new Error("stream unavailable");
      }),
    } as unknown as ReturnType<typeof readline.createInterface>);

    await expect(waitForLine(childProcess, /ready/)).rejects.toThrow(
      "stream unavailable",
    );
  });
});
