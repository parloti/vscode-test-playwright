import type { WebSocket } from "ws";

/**
 * Wait until a WebSocket opens, fails, closes, or reaches the connection limit.
 * @param ws The socket to observe.
 * @param timeoutMs The maximum connection time in milliseconds; 0 disables it.
 * @returns A promise that resolves when the socket opens.
 * @example
 * ```ts
 * await waitForWebSocketConnection(socket, 30_000);
 * ```
 */
export function waitForWebSocketConnection(ws: WebSocket, timeoutMs: number) {
  return new Promise<void>((resolve, reject) => {
    let connectionTimeout: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (connectionTimeout) clearTimeout(connectionTimeout);
      ws.removeListener("open", onOpen);
      ws.removeListener("error", onError);
      ws.removeListener("close", onClose);
    };
    const onOpen = () => {
      cleanup();
      resolve();
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onClose = () => {
      cleanup();
      reject(new Error("VS Code test server closed before connecting"));
    };

    ws.once("open", onOpen);
    ws.once("error", onError);
    ws.once("close", onClose);
    if (timeoutMs > 0) {
      connectionTimeout = setTimeout(() => {
        cleanup();
        reject(
          new Error(
            `Timed out connecting to the VS Code test server after ${String(timeoutMs)} ms`,
          ),
        );
        ws.terminate();
      }, timeoutMs);
    }
  });
}
