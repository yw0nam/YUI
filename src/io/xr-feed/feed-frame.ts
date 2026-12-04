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

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSignal(value: unknown): value is { id: string } {
  return isObject(value) && typeof value.id === "string";
}

function isSignalOrAbsent(value: unknown): boolean {
  return value === undefined || value === null || isSignal(value);
}

/** The frame when `value` is a JSON object of a known kind, else null. Only `kind` and the field types above are checked. */
export function parseFeedFrame(value: unknown): FeedFrame | null {
  if (!isObject(value)) return null;
  switch (value.kind) {
    case "directive":
      return isObject(value.envelope) &&
        isSignalOrAbsent(value.envelope.emotion) &&
        isSignalOrAbsent(value.envelope.motion)
        ? { kind: "directive", envelope: value.envelope as unknown as ControlEnvelope }
        : null;
    case "emotion":
      return value.signal === null || isSignal(value.signal)
        ? { kind: "emotion", signal: value.signal as RenderEmotionSignal | null }
        : null;
    case "ease_neutral":
      if (value.duration_ms !== null && !Number.isFinite(value.duration_ms)) return null;
      return { kind: "ease_neutral", duration_ms: value.duration_ms as number | null };
    case "motion":
      return value.signal === null || isSignal(value.signal)
        ? { kind: "motion", signal: value.signal as RenderMotionSignal | null }
        : null;
    case "release_kept":
      return { kind: "release_kept" };
    case "mouth":
      return Number.isFinite(value.value) ? { kind: "mouth", value: value.value as number } : null;
    case "mouth_stop":
      return { kind: "mouth_stop" };
    default:
      return null;
  }
}
