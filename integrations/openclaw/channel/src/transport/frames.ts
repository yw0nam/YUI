// WebSocket frames, the text and turn frame size caps, and the trimming that keeps an outbound frame under the text cap.
export type Frame = { type: string; [field: string]: unknown };
export type Segment = { cues: unknown[]; speech: string };

export const MAX_FRAME_BYTES = 262_144;
// The cap `ready` states for `turn`; its presence also tells the client the frame takes images.
export const MAX_TURN_BYTES = 4 * 1024 * 1024;
const SOURCE = "openclaw";

/** Whether a `tool_result` carries images: a non-empty list of strings. */
const hasImages = (value: unknown) =>
  Array.isArray(value) && value.length > 0 && value.every((url) => typeof url === "string");

/** The largest inbound frame of its type, in UTF-8 bytes: `turn`, and `tool_result` with images, may carry images up to the turn cap. */
export function inboundFrameCap(frame: Frame): number {
  const images = frame.type === "tool_result" && hasImages(frame.images);
  return frame.type === "turn" || images ? MAX_TURN_BYTES : MAX_FRAME_BYTES;
}

export function renderFrame(turnId: unknown, segments: Segment[]): Frame {
  return { type: "render", turn_id: turnId, source: SOURCE, segments };
}

const bytes = (text: string) => Buffer.byteLength(text, "utf8");

/** `text` without its last `count` UTF-8 bytes, never ending in half a character. */
function dropLastBytes(text: string, count: number): string {
  const raw = Buffer.from(text, "utf8");
  return raw
    .subarray(0, Math.max(raw.length - count, 0))
    .toString("utf8")
    .replace(/�+$/, "");
}

/** The frame as sent, its last speech (or its message) shortened until it fits; null when nothing left fits. */
export function fitFrame(frame: Frame): string | null {
  let body = JSON.stringify(frame);
  const segments = Array.isArray(frame.segments) ? (frame.segments as Segment[]) : [];
  while (bytes(body) > MAX_FRAME_BYTES) {
    const over = bytes(body) - MAX_FRAME_BYTES;
    const last = segments[segments.length - 1];
    if (last?.speech) last.speech = dropLastBytes(last.speech, over);
    else if (last) segments.pop();
    else if (typeof frame.message === "string" && frame.message) frame.message = dropLastBytes(frame.message, over);
    else return null;
    body = JSON.stringify(frame);
  }
  return body;
}
