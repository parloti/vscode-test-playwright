import type { Mock } from "vitest";
import type { WebSocket } from "ws";

import { vi } from "vitest";

import type { VSCodeEvaluator } from "../evaluator";

interface AutoRespondOptions {
  handleObjectId?: number;

  handleType?: "eventEmitter" | true;

  result?: unknown;
}

type EvaluatorLike = Pick<
  VSCodeEvaluator,
  "addListener" | "evaluate" | "release" | "removeListener"
>;

interface MockMainFrame {
  guid: string;
}

interface MockTracingContext {
  tracing: { onAfterCall: Mock; onBeforeCall: Mock };
}

interface MockTracingPage {
  context: () => MockTracingContext;

  guid: string;

  mainFrame: () => MockMainFrame;

  tracing: { onAfterCall: Mock; onBeforeCall: Mock };
}

interface MockWebSocket {
  emitClose: (code?: number, reason?: Buffer) => void;

  emitError: (error: Error) => void;

  emitMessage: (json: string) => void;

  ws: WebSocket;
}

interface MockWebSocketOptions {
  enableConnectionEvents?: boolean;

  onSend?: (payload: RequestPayload) => void;
}

interface RequestDescriptor {
  id: number;
  op: string;
}

interface RequestPayload {
  data: unknown;

  id: number;

  op: string;
}

interface RequestWithData {
  data: unknown;

  id: number;

  op: string;
}

/**
 * Automatically reply to a mock request using the requested handle options.
 * @param mock The mock WebSocket that receives the response.
 * @param request The request to answer.
 * @param request.data The request payload.
 * @param request.id The request identifier to echo in the response.
 * @param request.op The operation that determines the response shape.
 * @param options Optional values used to construct the response.
 * @param options.handleObjectId The object ID returned for a handle request; required when the invocation requests a handle.
 * @param options.handleType The marker used to identify the returned handle.
 * @param options.result The value returned for a non-handle invocation.
 * @example
 * ```ts
 * autoRespond(mock, { data: {}, id: 1, op: "release" });
 * ```
 */
export function autoRespond(
  mock: MockWebSocket,
  request: RequestWithData,
  options: AutoRespondOptions = {},
) {
  if (request.op === "invokeMethod") {
    const invokeData = request.data as { returnHandle?: boolean };
    respond(mock, request, {
      result: invokeData.returnHandle
        ? {
            __vscodeHandle: options.handleType ?? true,
            objectId: options.handleObjectId,
          }
        : (options.result ?? "value"),
    });
    return;
  }

  respond(mock, request, {});
}

/**
 * Create an evaluator double with spies for each evaluator operation.
 * @returns The evaluator-like object used by handle tests.
 * @example
 * ```ts
 * const evaluator = createEvaluatorMock();
 * ```
 */
export function createEvaluatorMock(): EvaluatorLike {
  const evaluate = vi.fn(() => "ok") as unknown as EvaluatorLike["evaluate"];

  return {
    addListener: vi.fn(),
    evaluate,
    release: vi.fn(),
    removeListener: vi.fn(),
  };
}

/**
 * Create a WebSocket test double that can emit responses to the evaluator.
 * @param options Optional behavior for the mock socket.
 * @param options.onSend A callback invoked after a request is sent.
 * @returns The mock socket and its response emitter.
 * @example
 * ```ts
 * const mock = createMockWebSocket();
 * ```
 */
export function createMockWebSocket(
  options: MockWebSocketOptions = {},
): MockWebSocket {
  let messageHandler: ((data: WebSocket.RawData) => void) | undefined;
  let closeHandler: ((code: number, reason: Buffer) => void) | undefined;
  let errorHandler: ((error: Error) => void) | undefined;

  const ws = {
    on: vi.fn((event: string, handler: (...arguments_: unknown[]) => void) => {
      switch (event) {
        case "close": {
          closeHandler = handler;
          break;
        }
        case "error": {
          errorHandler = handler;
          break;
        }
        case "message": {
          messageHandler = handler;
          break;
        }
      }
    }),
    once: options.enableConnectionEvents ? vi.fn() : undefined,
    removeListener: vi.fn(),
    send: vi.fn((payload: string) => {
      const request = JSON.parse(payload) as {
        data: unknown;

        id: number;

        op: string;
      };
      queueMicrotask(() => options.onSend?.(request));
    }),
  };

  return {
    emitClose: (code = 1006, reason = Buffer.alloc(0)) =>
      closeHandler?.(code, reason),
    emitError: (error) => errorHandler?.(error),
    emitMessage: (json: string) => messageHandler?.(Buffer.from(json)),
    ws: ws as unknown as WebSocket,
  };
}

/**
 * Create a page-like object with tracing method spies.
 * @returns A mock page and its tracing spies.
 * @example
 * ```ts
 * const page = createTracingPage();
 * ```
 */
export function createTracingPage(): MockTracingPage {
  const tracing = { onAfterCall: vi.fn(), onBeforeCall: vi.fn() };

  return {
    context: () => ({ tracing }),
    guid: "page-guid",
    mainFrame: () => ({ guid: "frame-guid" }),
    tracing,
  };
}

/**
 * Deliver a serialized response message to the mock evaluator.
 * @param mock The mock WebSocket receiving the response.
 * @param request The request metadata to echo in the response.
 * @param request.id The identifier of the request being answered.
 * @param request.op The operation associated with the response.
 * @param data The response payload.
 * @example
 * ```ts
 * respond(mock, { id: 1, op: "release" }, {});
 * ```
 */
export function respond(
  mock: MockWebSocket,
  request: RequestDescriptor,
  data: unknown,
) {
  mock.emitMessage(JSON.stringify({ data, id: request.id, op: request.op }));
}
