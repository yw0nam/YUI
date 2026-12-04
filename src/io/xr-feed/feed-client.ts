/** Connects the XR viewer to the desktop's viewer feed over SSE. */
import type { ControlEnvelope } from "../../contract";
import type { Logger } from "../../logger";
import type { RenderEmotionSignal, RenderMotionSignal } from "../../renderer";
import { type FeedFrame, parseFeedFrame } from "./feed-frame";

export interface FeedSink {
  directive(envelope: ControlEnvelope): void;
  emotion(signal: RenderEmotionSignal | null): void;
  easeNeutral(durationMs: number | null): void;
  motion(signal: RenderMotionSignal | null): void;
  releaseKept(): void;
  mouth(value: number): void;
  mouthStop(): void;
}

/** Clips that move or pin the desktop window; the viewer walks and sits on its own. */
const DESKTOP_ONLY_MOTIONS = [
  "walk",
  "jump",
  "falling",
  "landing",
  "climb_up",
  "climb_up_done",
  "climb_down",
  "climb_down_landing",
  "peek",
  "peek_in",
  "window_sit",
  "drag",
];

const isDesktopOnly = (id: string): boolean => DESKTOP_ONLY_MOTIONS.includes(id);

function withoutMotion(envelope: ControlEnvelope): ControlEnvelope {
  const forwarded: ControlEnvelope = { ...envelope };
  delete forwarded.motion;
  return forwarded;
}

function deliver(frame: FeedFrame, sink: FeedSink): void {
  switch (frame.kind) {
    case "directive": {
      const motion = frame.envelope.motion;
      sink.directive(
        motion && isDesktopOnly(motion.id) ? withoutMotion(frame.envelope) : frame.envelope,
      );
      return;
    }
    case "emotion":
      sink.emotion(frame.signal);
      return;
    case "ease_neutral":
      sink.easeNeutral(frame.duration_ms);
      return;
    case "motion":
      if (frame.signal && isDesktopOnly(frame.signal.id)) return;
      sink.motion(frame.signal);
      return;
    case "release_kept":
      sink.releaseKept();
      return;
    case "mouth":
      sink.mouth(frame.value);
      return;
    case "mouth_stop":
      sink.mouthStop();
      return;
  }
}

interface ConnectViewerFeedDeps {
  url: string;
  EventSourceCtor: typeof EventSource;
  sink: FeedSink;
  log: Pick<Logger, "warn" | "debug">;
}

/** Chromium's default reconnect delay; the feed sends no retry: field. */
const RECONNECT_MS = 3000;

export function connectViewerFeed(deps: ConnectViewerFeedDeps): { close(): void } {
  let source: EventSource | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let badFrameLogged = false;

  function open(): void {
    const opened = new deps.EventSourceCtor(deps.url);
    source = opened;

    opened.addEventListener("message", (event) => {
      let frame: FeedFrame | null = null;
      try {
        frame = parseFeedFrame(JSON.parse(event.data));
      } catch {
        frame = null;
      }
      if (!frame) {
        if (!badFrameLogged) {
          badFrameLogged = true;
          deps.log.warn("viewer_feed_bad_frame");
        }
        return;
      }
      deliver(frame, deps.sink);
    });
    opened.addEventListener("error", () => {
      deps.log.debug("viewer_feed_error");
      // A source the browser closed (non-200, wrong content type, CORS) never retries; one left CONNECTING retries itself.
      if (opened.readyState !== 2) return;
      deps.log.debug("viewer_feed_reconnect");
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        open();
      }, RECONNECT_MS);
    });
  }

  open();

  return {
    close: () => {
      source?.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
    },
  };
}
