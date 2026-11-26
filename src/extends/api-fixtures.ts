import type { VSCode, VSCodeFunctionOn, VSCodeHandle } from "../vscode-handle";
import type { VSCodeFixtures } from "./fixture-types";

import { ObjectHandle } from "../vscode-handle";

export const apiFixtures: VSCodeFixtures = {
  evaluateHandleInVSCode: async ({ _vscodeHandle }, use) => {
    const handles: ObjectHandle<unknown>[] = [];
    async function evaluateHandleInVSCode<R>(
      function_: VSCodeFunctionOn<VSCode, void, R>,
    ): Promise<VSCodeHandle<R>>;
    async function evaluateHandleInVSCode<R, Argument>(
      function_: VSCodeFunctionOn<VSCode, Argument, R>,
      argument: Argument,
    ): Promise<VSCodeHandle<R>>;

    /**
     * Evaluate a VS Code callback and track the returned handle.
     * @param function_ Callback executed by the VS Code process.
     * @param argument Optional argument passed to the callback.
     * @returns The handle returned by the callback.
     * @example
     * ```ts
     * await evaluateHandleInVSCode((vscode) => vscode.window);
     * ```
     */
    async function evaluateHandleInVSCode<R, Argument>(
      function_: VSCodeFunctionOn<VSCode, Argument, R>,
      argument?: Argument,
    ): Promise<VSCodeHandle<R>> {
      const handle =
        argument === undefined
          ? await _vscodeHandle.evaluateHandle(
              function_ as VSCodeFunctionOn<VSCode, void, R>,
            )
          : await _vscodeHandle.evaluateHandle(function_, argument);
      handles.push(handle);
      return handle;
    }
    await use(evaluateHandleInVSCode);
    await Promise.all(handles.map((h) => h.release()));
  },

  evaluateInVSCode: async ({ _vscodeHandle }, use) => {
    function evaluateInVSCode<R>(
      function_: VSCodeFunctionOn<VSCode, void, R>,
    ): Promise<R>;
    function evaluateInVSCode<R, Argument>(
      function_: VSCodeFunctionOn<VSCode, Argument, R>,
      argument: Argument,
    ): Promise<R>;

    /**
     * Evaluate a callback in the VS Code process.
     * @param function_ Callback executed by the VS Code process.
     * @param argument Optional argument passed to the callback.
     * @returns The value returned by the callback.
     * @example
     * ```ts
     * await evaluateInVSCode((vscode) => vscode.version);
     * ```
     */
    function evaluateInVSCode<R, Argument>(
      function_: VSCodeFunctionOn<VSCode, Argument, R>,
      argument?: Argument,
    ): Promise<R> {
      return argument === undefined
        ? _vscodeHandle.evaluate(function_ as VSCodeFunctionOn<VSCode, void, R>)
        : _vscodeHandle.evaluate(function_, argument);
    }
    await use(evaluateInVSCode);
  },

  page: ({ workbox }, use) => use(workbox),

  workbox: async ({ electronApp }, use) => {
    await use(await electronApp.firstWindow());
  },
};
