import type { WebSocket } from "ws";

import { Buffer } from "node:buffer";

/**
 * Converts the possible `ws` message payload formats into UTF-8 text.
 * @param data Raw message payload from a WebSocket.
 * @returns The decoded message text.
 * @example
 * ```ts
 * decodeWebSocketMessage(Buffer.from("hello"));
 * ```
 */
export function decodeWebSocketMessage(data: WebSocket.RawData): string {
  const buffer = Array.isArray(data)
    ? Buffer.concat(data)
    : Buffer.isBuffer(data)
      ? data
      : Buffer.from(data);

  return buffer.toString("utf8");
}
