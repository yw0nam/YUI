/** The leading `[TIME_SENSITIVE]` token by which a backend marks a reminder the user asked for. */

import type { RenderSegment } from "../websocket/websocket-frames";

const TOKEN = /^\s*\[TIME_SENSITIVE\]\s*/;

/** Takes the token off the start of the first segment that has speech; anywhere else it is ordinary text. */
export function takeTimeSensitive(segments: readonly RenderSegment[]): {
  segments: readonly RenderSegment[];
  timeSensitive: boolean;
} {
  const first = segments.findIndex((segment) => segment.speech?.trim());
  const speech = segments[first]?.speech ?? "";
  if (!TOKEN.test(speech)) return { segments, timeSensitive: false };
  return {
    segments: segments.with(first, { ...segments[first], speech: speech.replace(TOKEN, "") }),
    timeSensitive: true,
  };
}
