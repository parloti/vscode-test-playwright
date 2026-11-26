import { afterEach, describe, expect, it, vi } from "vitest";

import {
  autoRespond,
  createMockWebSocket,
  createTracingPage,
  respond,
} from "./__tests__";
import { VSCodeTransport } from "./transport";

afterEach(() => vi.useRealTimers());

describe(VSCodeTransport, () => {
  it("registers and dispatches event listeners", async () => {
    const mock = createMockWebSocket({
      onSend: (request) => {
        autoRespond(mock, request, { handleObjectId: 5 });
      },
    });
    const transport = new VSCodeTransport(mock.ws, undefined);
    const listener = vi.fn();
    await transport.addListener(5, listener);

    mock.emitMessage(
      JSON.stringify({
        data: { event: "payload", objectId: 5 },
        op: "dispatchEvent",
      }),
    );

    expect(listener).toHaveBeenCalledWith("payload");
  });

  it("ignores duplicate listener registration", async () => {
    const mock = createMockWebSocket({
      onSend: (request) => {
        autoRespond(mock, request);
      },
    });
    const transport = new VSCodeTransport(mock.ws, undefined);
    const listener = vi.fn();

    await transport.addListener(5, listener);
    await transport.addListener(5, listener);

    expect(mock.ws.send).toHaveBeenCalledTimes(1);
  });

  it("unregisters listeners and notifies the remote side", async () => {
    const mock = createMockWebSocket({
      onSend: (request) => {
        autoRespond(mock, request);
      },
    });
    const transport = new VSCodeTransport(mock.ws, undefined);
    const listener = vi.fn();
    await transport.addListener(5, listener);

    await transport.removeListener(5, listener);

    const unregisterRequest = vi.mocked(mock.ws.send).mock.calls.at(-1)?.[0];
    expect(unregisterRequest).toEqual(
      expect.stringContaining('"op":"unregisterEvent"'),
    );
  });

  it("no-ops when removing listeners that were never registered", async () => {
    const mock = createMockWebSocket();
    const transport = new VSCodeTransport(mock.ws, undefined);

    await transport.removeListener(1, vi.fn());

    expect(mock.ws.send).not.toHaveBeenCalled();
  });

  it("ignores events without an object ID or a registered listener", async () => {
    const mock = createMockWebSocket({
      onSend: (request) => {
        autoRespond(mock, request);
      },
    });
    const transport = new VSCodeTransport(mock.ws, undefined);
    const listener = vi.fn();
    await transport.addListener(9, listener);

    mock.emitMessage(
      JSON.stringify({ data: { event: "ignored" }, op: "dispatchEvent" }),
    );
    mock.emitMessage(
      JSON.stringify({
        data: { event: "ignored", objectId: 42 },
        op: "dispatchEvent",
      }),
    );

    expect(listener).not.toHaveBeenCalled();
  });

  it("throws when a response is missing a request id", () => {
    const mock = createMockWebSocket();
    const transport = new VSCodeTransport(mock.ws, undefined);

    const act = () => {
      mock.emitMessage(
        JSON.stringify({ data: undefined, op: "registerEvent" }),
      );
    };

    expect(act).toThrow(
      "Could not find request ID for response op registerEvent",
    );
    expect(transport).toBeDefined();
  });

  it("throws when a response references an unknown pending request", () => {
    const mock = createMockWebSocket();
    const transport = new VSCodeTransport(mock.ws, undefined);

    const act = () => {
      mock.emitMessage(
        JSON.stringify({ data: undefined, id: 404, op: "registerEvent" }),
      );
    };

    expect(act).toThrow("Could not find promise for request with ID 404");
    expect(transport).toBeDefined();
  });

  it.each([
    {
      code: 1006,
      message: "VS Code connection closed: network closed",
      reason: Buffer.from("network closed"),
    },
    {
      code: 1011,
      message: "VS Code connection closed with code 1011",
      reason: Buffer.alloc(0),
    },
  ])(
    "rejects pending requests when the socket closes",
    async ({ code, message, reason }) => {
      const mock = createMockWebSocket({ enableConnectionEvents: true });
      const transport = new VSCodeTransport(mock.ws, undefined);
      const request = transport.sendAndWaitWithTrace("release", {});

      mock.emitClose(code, reason);

      await expect(request).rejects.toThrow(message);
    },
  );

  it("removes a failed event subscription after the socket errors", async () => {
    const mock = createMockWebSocket({ enableConnectionEvents: true });
    const transport = new VSCodeTransport(mock.ws, undefined, 0);
    const listener = vi.fn();
    const error = new Error("socket failed");
    const registration = transport.addListener(5, listener);

    mock.emitError(error);

    await expect(registration).rejects.toBe(error);
    await expect(transport.addListener(5, listener)).rejects.toBe(error);
  });

  it("bounds expired request IDs and ignores late responses still tracked", async () => {
    vi.useFakeTimers();
    const mock = createMockWebSocket();
    const transport = new VSCodeTransport(mock.ws, undefined, 1);
    const requests = Array.from({ length: 1000 + 1 }, () =>
      transport.sendAndWaitWithTrace("release", {}),
    );
    const settledRequests = Promise.allSettled(requests);

    await vi.advanceTimersByTimeAsync(1);
    const results = await settledRequests;

    expect(results.every((result) => result.status === "rejected")).toBe(true);
    expect(() => {
      mock.emitMessage(JSON.stringify({ data: {}, id: 1, op: "release" }));
    }).toThrow("Could not find promise for request with ID 1");
    expect(() => {
      mock.emitMessage(JSON.stringify({ data: {}, id: 2, op: "release" }));
    }).not.toThrow();
  });

  it("rejects invokeMethod responses that contain errors", async () => {
    const mock = createMockWebSocket({
      onSend: (request) => {
        respond(mock, request, {
          error: { message: "boom", stack: "stack-trace" },
        });
      },
    });
    const transport = new VSCodeTransport(mock.ws, undefined);

    const evaluation = transport.sendAndWaitWithTrace("invokeMethod", {
      fn: "()",
      objectId: 0,
      params: [],
      returnHandle: false,
    });

    await expect(evaluation).rejects.toThrow("boom");
    await expect(evaluation).rejects.toMatchObject({ stack: "stack-trace" });
  });

  it("records traced calls when a Playwright page is provided", async () => {
    const page = createTracingPage();
    const mock = createMockWebSocket({
      onSend: (request) => {
        autoRespond(mock, request, { handleObjectId: 10 });
      },
    });
    const transport = new VSCodeTransport(mock.ws, page);

    const result = await transport.sendAndWaitWithTrace("invokeMethod", {
      fn: "()",
      objectId: 0,
      params: [],
      returnHandle: true,
    });

    expect(result).toStrictEqual({
      result: { __vscodeHandle: true, objectId: 10 },
    });
    expect(page.tracing.onBeforeCall).toHaveBeenCalledTimes(1);
    expect(page.tracing.onAfterCall).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        error: undefined,
        method: "evaluateHandle",
        result: { result: { __vscodeHandle: true, objectId: 10 } },
        type: "vscodeHandle",
      }),
    );
  });

  it("records traced call failures when remote invocation rejects", async () => {
    const page = createTracingPage();
    const mock = createMockWebSocket({
      onSend: (request) => {
        respond(mock, request, {
          error: { message: "remote failure", stack: "trace" },
        });
      },
    });
    const transport = new VSCodeTransport(mock.ws, page);

    const evaluation = transport.sendAndWaitWithTrace("invokeMethod", {
      fn: "()",
      objectId: 0,
      params: [],
      returnHandle: false,
    });

    await expect(evaluation).rejects.toThrow("remote failure");
    expect(page.tracing.onAfterCall).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        error: {
          error: expect.objectContaining({ message: "remote failure" }) as {
            message: string;
          },
        },
      }),
    );
  });

  it("wraps non-Error transport failures for tracing", async () => {
    const page = createTracingPage();
    const mock = createMockWebSocket();
    vi.mocked(mock.ws.send).mockImplementation(() => {
      throw "socket failure" as unknown as Error;
    });
    const transport = new VSCodeTransport(mock.ws, page);

    const request = transport.sendAndWaitWithTrace("release", {});

    await expect(request).rejects.toThrow("socket failure");
    expect(page.tracing.onAfterCall).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        error: {
          error: expect.objectContaining({ message: "socket failure" }) as {
            message: string;
          },
        },
      }),
    );
  });
});
