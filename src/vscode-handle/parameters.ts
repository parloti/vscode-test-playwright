import type { SerializedValue } from "../protocol";

import { EventEmitterHandle, ObjectHandle } from "./object-handle";

/**
 * Convert an argument into the form sent to the VS Code process.
 * @param argument The value or handle to serialize.
 * @returns The recursively serialized parameter value.
 * @example
 * ```ts
 * toRemoteParameter({ value: objectHandle });
 * ```
 */
export function toRemoteParameter(argument: unknown): SerializedValue {
  if (typeof argument === "object" && !argument) return argument;
  switch (typeof argument) {
    case "boolean":
    case "number":
    case "string":
    case "undefined": {
      return argument;
    }
  }
  if (argument instanceof ObjectHandle)
    return {
      __vscodeHandle:
        argument instanceof EventEmitterHandle ? "eventEmitter" : true,
      objectId: argument.objectId,
    };
  if (Array.isArray(argument))
    return argument.map((parameter) => toRemoteParameter(parameter));
  if (typeof argument !== "object") return {};
  const parameters: Record<string, SerializedValue> = {};
  for (const [key, value] of Object.entries(argument))
    parameters[key] = toRemoteParameter(value);
  return parameters;
}
