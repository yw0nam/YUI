/** The leading `[TIME_SENSITIVE]` token by which a backend marks a reminder the user asked for. */

import type { RenderSegment } from "../websocket/websocket-frames";

export function takeTimeSensitive(segments: readonly RenderSegment[]): {
  segments: readonly RenderSegment[];
  timeSensitive: boolean;
} {
  return { segments, timeSensitive: false };
}
