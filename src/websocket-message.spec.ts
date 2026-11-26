import { describe, expect, it } from "vitest";

import { decodeWebSocketMessage } from "./websocket-message";

describe(decodeWebSocketMessage, () => {
  it("decodes a message split across buffers", () => {
    expect(
      decodeWebSocketMessage([Buffer.from("hello "), Buffer.from("world")]),
    ).toBe("hello world");
  });

  it("decodes an ArrayBuffer message", () => {
    const message = new ArrayBuffer(5);
    new Uint8Array(message).set([104, 101, 108, 108, 111]);

    expect(decodeWebSocketMessage(message)).toBe("hello");
  });
});
