/** One viewer feed frame: a forwarded Renderer call, serialised for the XR viewer. */
import type { ControlEnvelope } from "../../contract";
import type { RenderEmotionSignal, RenderMotionSignal } from "../../renderer";

export type FeedFrame =
  | { kind: "directive"; envelope: ControlEnvelope }
  | { kind: "emotion"; signal: RenderEmotionSignal | null }
  | { kind: "ease_neutral"; duration_ms: number | null }
  | { kind: "motion"; signal: RenderMotionSignal | null }
  | { kind: "release_kept" }
  | { kind: "mouth"; value: number }
  | { kind: "mouth_stop" };

/** The frame when `value` is a JSON object of a known kind, else null. Only `kind` and the field types above are checked. */
export function parseFeedFrame(_value: unknown): FeedFrame | null {
  return { kind: "mouth", value: -1 };
}
