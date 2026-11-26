import type { SerializedValue, VSCodeHandleObject } from "../protocol";

/**
 * Restore VS Code handles inside an invocation parameter.
 * @param parameter The serialized value received from the client.
 * @param objectsById Remote objects indexed by handle ID.
 * @returns The value passed to the VS Code API.
 * @example
 * ```ts
 * fromRemoteParameter({ count: 1 }, objectsById);
 * ```
 */
export function fromRemoteParameter(
  parameter: SerializedValue,
  objectsById: ReadonlyMap<number, unknown>,
): unknown {
  if (parameter === null) return parameter;
  switch (typeof parameter) {
    case "boolean":
    case "number":
    case "string":
    case "undefined": {
      return parameter;
    }
  }
  if (typeof parameter === "object" && "__vscodeHandle" in parameter) {
    const handle = parameter as VSCodeHandleObject;
    return objectsById.get(handle.objectId);
  }
  return Array.isArray(parameter)
    ? parameter.map((value) => fromRemoteParameter(value, objectsById))
    : Object.fromEntries(
        Object.entries(parameter).map(([key, value]) => [
          key,
          fromRemoteParameter(value, objectsById),
        ]),
      );
}
