import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";

import type { SentMessage } from "./__tests__";

import { loadInjectedModule, moduleLoad } from "./__tests__";

describe("run", () => {
  let exitHandler: ((code?: number) => void) | undefined;

  beforeEach(() => {
    vi.resetModules();
    exitHandler = undefined;
    vi.spyOn(process, "on").mockImplementation((event, handler) => {
      if (event === "exit") {
        exitHandler = handler as (code?: number) => void;
      }
      return process;
    });
  });

  afterEach(() => {
    moduleLoad.restore?.();
    moduleLoad.restore = undefined;
    vi.restoreAllMocks();
  });

  it("accepts a websocket connection and shuts down cleanly", async () => {
    const { run } = await loadInjectedModule();
    const stderrSpy = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => void 0);

    const runPromise = run();
    await vi.waitUntil(
      () =>
        stderrSpy.mock.calls.some(([chunk]) =>
          String(chunk).includes("VSCodeTestServer listening on"),
        ),
      { timeout: 5000 },
    );

    const listeningBanner = stderrSpy.mock.calls.find(([chunk]) =>
      String(chunk).includes("VSCodeTestServer listening on"),
    );
    const portMatch = /localhost:(\d+)/.exec(String(listeningBanner?.[0]));
    const port = Number(portMatch?.[1]);

    const client = new WebSocket(`ws://localhost:${String(port)}`);
    await new Promise<void>((resolve, reject) => {
      client.once("open", () => {
        resolve();
      });
      client.once("error", reject);
    });

    client.send(
      JSON.stringify({
        data: { fn: "(vscode) => vscode.version", params: [] },
        id: 1,
        op: "invokeMethod",
      }),
    );

    const response = await new Promise<SentMessage>((resolve, reject) => {
      client.once("message", (data) => {
        const message = Array.isArray(data)
          ? Buffer.concat(data)
          : Buffer.isBuffer(data)
            ? data
            : Buffer.from(data);
        resolve(JSON.parse(message.toString("utf8")) as SentMessage);
      });
      client.once("error", reject);
    });

    expect(response).toMatchObject({
      data: { result: "1.test.0" },
      id: 1,
      op: "invokeMethod",
    });

    client.close();
    exitHandler?.(0);
    await runPromise;

    stderrSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });
});
