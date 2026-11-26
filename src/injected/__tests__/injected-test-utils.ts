import { createRequire } from "node:module";
import { vi } from "vitest";
import { WebSocket } from "ws";

const require = createRequire(import.meta.url);

export const mockVscode: MockVSCode = (() => {
  const eventSubscriptions: MockEventSubscription[] = [];

  class EventEmitter<T = unknown> {
    private _listeners: ((event: T) => void)[] = [];

    event(listener: (event: T) => void) {
      const listeners = this._listeners;
      listeners.push(listener);
      const index = listeners.length - 1;
      const disposable = {
        dispose: vi.fn(() => {
          listeners.splice(index, 1);
        }),
      };
      eventSubscriptions.push(disposable);
      return { dispose: disposable.dispose };
    }

    fire(event: T) {
      for (const listener of this._listeners) listener(event);
    }
  }

  class TestDisposable {
    disposed = false;

    dispose() {
      this.disposed = true;
    }
  }
  const disposable = new TestDisposable();

  return {
    disposable,
    EventEmitter,
    eventSubscriptions,
    version: "1.test.0",
    window: { title: "test-window" },
  };
})();

export const moduleLoad = { restore: undefined as (() => void) | undefined };

/** Shape returned when an invocation requests an object handle. */
export interface HandleResponse {
  /** Serialized handle details. */
  result: HandleDetails;
}

export interface MockServerWebSocket {
  close: ReturnType<typeof vi.fn>;

  emitClose: () => void;

  emitError: (error: Error) => void;

  emitMessage: (json: string) => void;

  sent: SentMessage[];

  ws: WebSocket;
}

export interface SentMessage {
  data: unknown;

  id: number | undefined;

  op: string;
}

/** Identifies an object tracked by the injected server. */
interface HandleDetails {
  /** Numeric server-side handle identifier. */
  objectId: number;
}

/** Captures the mock subscription's cleanup operation. */
interface MockEventSubscription {
  /** Removes the listener associated with the subscription. */
  dispose: ReturnType<typeof vi.fn>;
}

interface MockServerContext {
  mock: MockServerWebSocket;
}

interface MockVSCode {
  disposable: {
    dispose: () => void;

    disposed: boolean;
  };

  EventEmitter: new () => {
    event: (listener: (event: unknown) => void) => MockEventSubscription;

    fire: (event: unknown) => void;
  };

  eventSubscriptions: MockEventSubscription[];

  version: string;

  window: { title: string };
}

/**
 * Create a WebSocket test double that records sends and emits server events.
 * @returns The mock socket and its test control methods.
 * @example
 * ```ts
 * const mock = createMockServerWebSocket();
 * ```
 */
export function createMockServerWebSocket(): MockServerWebSocket {
  let closeHandler: (() => void) | undefined;
  let errorHandler: ((error: Error) => void) | undefined;
  let messageHandler: ((data: WebSocket.RawData) => void) | undefined;
  const sent: SentMessage[] = [];

  const ws = {
    close: vi.fn(),
    on: vi.fn(
      (
        event: string,
        handler:
          | (() => void)
          | ((data: WebSocket.RawData) => void)
          | ((error: Error) => void),
      ) => {
        switch (event) {
          case "close": {
            closeHandler = handler as () => void;
            break;
          }
          case "error": {
            errorHandler = handler as (error: Error) => void;
            break;
          }
          case "message": {
            messageHandler = handler as (data: WebSocket.RawData) => void;
            break;
          }
        }
      },
    ),
    send: vi.fn((payload: string) => {
      sent.push(JSON.parse(payload) as SentMessage);
    }),
  };

  return {
    close: ws.close,
    emitClose: () => closeHandler?.(),
    emitError: (error: Error) => errorHandler?.(error),
    emitMessage: (json: string) => messageHandler?.(Buffer.from(json)),
    sent,
    ws: ws as unknown as WebSocket,
  };
}

/**
 * Load the injected module with the mocked VS Code API installed.
 * @returns The injected module exports.
 * @example
 * ```ts
 * const { VSCodeTestServer } = await loadInjectedModule();
 * ```
 */
export async function loadInjectedModule() {
  moduleLoad.restore?.();
  moduleLoad.restore = mockVscodeModule();
  return import("../index");
}

/**
 * Route `vscode` imports to the test double and return a restore callback.
 * @returns A function that restores Node's original module loader.
 * @example
 * ```ts
 * const restore = mockVscodeModule();
 * ```
 */
export function mockVscodeModule() {
  interface RuntimeModule {
    _load: (request: string, parent: NodeJS.Module, isMain: boolean) => unknown;
  }

  const { Module: runtimeModule } = require("node:module") as {
    Module: RuntimeModule;
  };
  const originalLoad = runtimeModule._load;
  const moduleLoaders = new Map<string, RuntimeModule["_load"]>([
    ["vscode", () => mockVscode],
  ]);

  runtimeModule._load = function load(
    request: string,
    parent: NodeJS.Module,
    isMain: boolean,
  ) {
    return Reflect.apply(
      moduleLoaders.getOrInsert(request, originalLoad),
      runtimeModule,
      [request, parent, isMain],
    );
  };

  return () => {
    runtimeModule._load = originalLoad;
  };
}

/**
 * Wait until the mock socket records a response with the requested ID.
 * @param mock The socket mock that captures server messages.
 * @param id The request ID to wait for.
 * @returns The captured message matching the request ID.
 * @example
 * ```ts
 * const response = await waitForResponse(mock, 1);
 * ```
 */
export async function waitForResponse(mock: MockServerWebSocket, id: number) {
  await vi.waitUntil(() => mock.sent.some((message) => message.id === id), {
    timeout: 1000,
  });
  const response: unknown = mock.sent.find((message) => message.id === id);
  return response as SentMessage;
}

/**
 * Run a callback while a mocked VS Code test server is active.
 * @param testFn The test callback that receives the mock socket.
 * @example
 * ```ts
 * await withRunningServer(async ({ mock }) => mock.emitClose());
 * ```
 */
export async function withRunningServer(
  testFn: (context: MockServerContext) => Promise<void> | void,
) {
  let exitHandler: ((code?: number) => void) | undefined;
  const processOn = vi
    .spyOn(process, "on")
    .mockImplementation((_event, handler) => {
      exitHandler = handler as (code?: number) => void;
      return process;
    });

  const { VSCodeTestServer } = await loadInjectedModule();
  const mock = createMockServerWebSocket();
  const server = new VSCodeTestServer(mock.ws);
  const runPromise = server.run();

  try {
    await testFn({ mock });
  } finally {
    mock.emitClose();
    exitHandler?.(0);
    await runPromise;
    processOn.mockRestore();
  }
}
