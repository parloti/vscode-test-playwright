import type { RemoteErrorData } from "../protocol";

/**
 * Recreate an error using the message and stack received from VS Code.
 * @param errorData The error details returned by the remote process.
 * @returns An Error carrying the remote message and stack.
 * @example
 * ```ts
 * createRemoteError({ message: "Command failed" });
 * ```
 */
export function createRemoteError(errorData: RemoteErrorData) {
  const error = new Error(errorData.message);
  Object.defineProperty(error, "stack", {
    configurable: true,
    value: errorData.stack,
    writable: true,
  });
  return error;
}
