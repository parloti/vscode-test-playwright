import type { MessageRequestDataMap } from "../protocol";

export interface TraceCallMetadata {
  endTime: number;

  error?: unknown;

  frameId: string;

  id: string;

  /**
   * Indicates whether the call is internal to the system and should not be exposed in user-facing logs.
   */
  internal: boolean;

  log: string[];

  method: "evaluate" | "evaluateHandle";

  objectId: string;

  pageId: string;

  params: { data: unknown; op: keyof MessageRequestDataMap };

  result?: unknown;

  startTime: number;

  type: string;
}

export interface TracingPage {
  context(): TracingContext;

  guid: string;

  mainFrame(): TracingFrame;
}

interface TracingContext {
  tracing: {
    onAfterCall(
      frame: TracingFrame,
      metadata: TraceCallMetadata,
    ): Promise<void> | void;

    onBeforeCall(
      frame: TracingFrame,
      metadata: TraceCallMetadata,
    ): Promise<void> | void;
  };
}

interface TracingFrame {
  guid: string;
}
