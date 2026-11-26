import { describe, expect, it, vi } from "vitest";

import type { VSCode } from "../vscode-handle";
import type { VSCodeTestFixtureTypes } from "./fixture-types";

import { runFixture } from "./__tests__";
import { expect as vscodeExpect } from "./expect";

const evaluateFunction = (vscode: VSCode, argument: EvaluateArgument) => ({
  value: argument.value,
  version: vscode.version,
});
const evaluateVersion = (vscode: VSCode) => vscode.version;

describe("VS Code API fixtures", () => {
  it("preserves the Playwright expect API", () => {
    vscodeExpect(1).toBe(1);
    expect(vscodeExpect.extend).toBeDefined();
  });

  it("exposes evaluate functions and releases created handles", async () => {
    const release = vi.fn();
    const argument = { value: 1 };
    const handleCalls: unknown[][] = [];
    const handle = {
      evaluate: vi.fn((fn: unknown, argument: unknown) =>
        Promise.resolve([fn, argument]),
      ),
      evaluateHandle: vi.fn((...arguments_: unknown[]) => {
        handleCalls.push(arguments_);
        return Promise.resolve({ release });
      }),
    };
    const evaluate = vi.fn((fn: unknown, argument: unknown) =>
      handle.evaluate(fn, argument),
    );
    const evaluateHandle = vi.fn((fn: unknown, argument: unknown) =>
      handle.evaluateHandle(fn, argument),
    );
    let exposedEvaluate!: VSCodeTestFixtureTypes["evaluateInVSCode"];

    await runFixture(
      "evaluateInVSCode",
      { _vscodeHandle: { evaluate } },
      (fn) => {
        exposedEvaluate = fn;
      },
    );
    await expect(exposedEvaluate(evaluateFunction, argument)).resolves.toEqual([
      evaluateFunction,
      argument,
    ]);
    await expect(exposedEvaluate(evaluateVersion)).resolves.toEqual([
      evaluateVersion,
      undefined,
    ]);

    await runFixture(
      "evaluateHandleInVSCode",
      { _vscodeHandle: { evaluateHandle } },
      async (fn) => {
        await fn(evaluateFunction, argument);
        await fn(evaluateVersion);
      },
    );

    expect(evaluate).toHaveBeenCalledWith(evaluateFunction, argument);
    expect(evaluateHandle).toHaveBeenCalledWith(evaluateFunction, argument);
    expect(handleCalls).toEqual([
      [evaluateFunction, argument],
      [evaluateVersion, undefined],
    ]);
    expect(release).toHaveBeenCalledTimes(2);
  });

  it("provides page and workbox from the first VS Code window", async () => {
    const page = { id: "page" };
    let workbox: unknown;
    let pageFixture: unknown;

    await runFixture(
      "workbox",
      { electronApp: { firstWindow: () => Promise.resolve(page) } },
      (value) => {
        workbox = value;
      },
    );
    await runFixture("page", { workbox }, (value) => {
      pageFixture = value;
    });

    expect(workbox).toBe(page);
    expect(pageFixture).toBe(page);
  });
});

interface EvaluateArgument {
  value: number;
}
