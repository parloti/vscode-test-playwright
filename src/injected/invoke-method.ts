import type {
  MessageRequestDataMap,
  MessageResponseDataMap,
} from "../protocol";
import type { TrackedObjects } from "./objects";

import { fromRemoteParameter } from "./parameters";

type RemoteFunction = (context: unknown, ...params: unknown[]) => unknown;

/**
 * Invoke a function inside the VS Code extension host and serialize the outcome.
 * @param objects The registry of remote objects used for context lookup.
 * @param request The invokeMethod request payload.
 * @param request.fn Source text of the function to evaluate.
 * @param request.objectId Optional id of the tracked object to invoke on.
 * @param request.params Serialized arguments passed to the function.
 * @param request.returnHandle Whether to return a reusable handle for the result.
 * @returns The serialized result or error payload for the request.
 * @example
 * ```ts
 * await invokeMethod(objects, { fn: "() => 1", params: [] });
 * ```
 */
export async function invokeMethod(
  objects: TrackedObjects,
  request: MessageRequestDataMap["invokeMethod"],
): Promise<MessageResponseDataMap["invokeMethod"]> {
  const { fn, objectId, params, returnHandle } = request;
  const context = objects.context(objectId);
  if (!context) throw new Error(`No object with ID ${String(objectId)} found`);

  let result: unknown;
  let error: MessageResponseDataMap["invokeMethod"]["error"];

  try {
    const function_ = compileRemoteFunction(fn);
    result = await function_(
      context,
      ...params.map((parameter) =>
        fromRemoteParameter(parameter, objects.objectsById),
      ),
    );
    if (returnHandle) {
      result = objects.trackHandle(result);
    }
  } catch (error_) {
    const resolvedError =
      error_ instanceof Error ? error_ : new Error(String(error_));
    error = {
      message: resolvedError.message,
      ...(resolvedError.stack && { stack: resolvedError.stack }),
    };
  }
  return error ? { error, result } : { result };
}

/**
 * Compile function source received from the test runner.
 * @param fn Source text of the function expression to compile.
 * @returns The compiled function ready to receive the remote context and parameters.
 * @example
 * ```ts
 * compileRemoteFunction("(vscode) => vscode.version");
 * ```
 */
function compileRemoteFunction(fn: string): RemoteFunction {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- Remote invocation intentionally evaluates function source.
  return (new Function(`return ${fn}`) as () => RemoteFunction)();
}
