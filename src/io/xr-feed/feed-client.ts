/** Connects the XR viewer to the desktop's viewer feed over SSE. */
import type { ControlEnvelope } from "../../contract";
import type { Logger } from "../../logger";
import type { RenderEmotionSignal, RenderMotionSignal } from "../../renderer";

export interface FeedSink {
  directive(envelope: ControlEnvelope): void;
  emotion(signal: RenderEmotionSignal | null): void;
  easeNeutral(durationMs: number | null): void;
  motion(signal: RenderMotionSignal | null): void;
  releaseKept(): void;
  mouth(value: number): void;
  mouthStop(): void;
}

interface ConnectViewerFeedDeps {
  url: string;
  EventSourceCtor: typeof EventSource;
  sink: FeedSink;
  log: Pick<Logger, "warn" | "debug">;
}

export function connectViewerFeed(_deps: ConnectViewerFeedDeps): { close(): void } {
  return { close() {} };
}
