import type { WebSocket } from "ws";

import { afterEach, describe, expect, it, vi } from "vitest";

import { TestEventTarget } from "./__tests__";
import { waitForWebSocketConnection } from "./worker-fixtures-connection";

afterEach(() => vi.useRealTimers());

const createWebSocket = () => {
  const socket = Object.assign(new TestEventTarget(), { terminate: vi.fn() });
  return socket as unknown as WebSocket;
};

describe(waitForWebSocketConnection, () => {
  it("resolves after the socket opens and removes its listeners", async () => {
    const socket = createWebSocket();
    const connection = waitForWebSocketConnection(socket, 30_000);

    socket.emit("open");

    await expect(connection).resolves.toBeUndefined();
    expect(socket.listenerCount("open")).toBe(0);
    expect(socket.listenerCount("error")).toBe(0);
    expect(socket.listenerCount("close")).toBe(0);
  });

  it("rejects with the socket error and detaches its listeners", async () => {
    const socket = createWebSocket();
    const error = new Error("WebSocket connection failed");
    const connection = waitForWebSocketConnection(socket, 0);

    socket.emit("error", error);

    await expect(connection).rejects.toBe(error);
    expect(socket.listenerCount("open")).toBe(0);
    expect(socket.listenerCount("error")).toBe(0);
    expect(socket.listenerCount("close")).toBe(0);
  });

  it("rejects if the socket closes before opening", async () => {
    const socket = createWebSocket();
    const connection = waitForWebSocketConnection(socket, 0);

    socket.emit("close");

    await expect(connection).rejects.toThrow(
      "VS Code test server closed before connecting",
    );
  });

  it("terminates and cleans up a socket after the connection timeout", async () => {
    vi.useFakeTimers();
    const socket = createWebSocket();
    const connection = waitForWebSocketConnection(socket, 5);
    await expect(
      Promise.all([connection, vi.advanceTimersByTimeAsync(5)]),
    ).rejects.toThrow(
      "Timed out connecting to the VS Code test server after 5 ms",
    );
    expect(socket.terminate).toHaveBeenCalledOnce();
    expect(socket.listenerCount("open")).toBe(0);
    expect(socket.listenerCount("error")).toBe(0);
    expect(socket.listenerCount("close")).toBe(0);
  });
});
