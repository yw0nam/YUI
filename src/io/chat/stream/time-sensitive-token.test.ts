/** time-sensitive-token.test.ts — which leading `[TIME_SENSITIVE]` token marks a frame, and what stays of it. */

import { expect, it } from "vitest";
import type { RenderSegment } from "../websocket/websocket-frames";
import { takeTimeSensitive } from "./time-sensitive-token";

const CUES = [{ emotion_id: "happy" }];
const it3 = { speech: "It is 3." };

it.each<[string, RenderSegment[], RenderSegment[], boolean]>([
  ["the first segment's start", [{ speech: "[TIME_SENSITIVE] It is 3." }], [it3], true],
  ["blanks around it", [{ speech: " \n[TIME_SENSITIVE]\n\nIt is 3." }], [it3], true],
  [
    "the first segment that speaks",
    [{ cues: CUES }, { cues: CUES, speech: "[TIME_SENSITIVE]" }, it3],
    [{ cues: CUES }, { cues: CUES, speech: "" }, it3],
    true,
  ],
  [
    "a later segment",
    [it3, { speech: "[TIME_SENSITIVE] Go." }],
    [it3, { speech: "[TIME_SENSITIVE] Go." }],
    false,
  ],
  [
    "the middle of a sentence",
    [{ speech: "Say [TIME_SENSITIVE]." }],
    [{ speech: "Say [TIME_SENSITIVE]." }],
    false,
  ],
  ["cues alone", [{ cues: CUES }], [{ cues: CUES }], false],
  ["no segment", [], [], false],
])("reads the token at %s", (_where, given, segments, timeSensitive) => {
  expect(takeTimeSensitive(given)).toEqual({ segments, timeSensitive });
});
