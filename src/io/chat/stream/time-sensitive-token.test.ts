/** time-sensitive-token.test.ts — which leading `[TIME_SENSITIVE]` token marks a frame, and what stays of it. */

import { expect, it } from "vitest";
import type { RenderSegment } from "../websocket/websocket-frames";
import { takeTimeSensitive } from "./time-sensitive-token";

const CUES = [{ emotion_id: "happy" }];

it("takes the token off the start of the first segment that has speech, and nowhere else", () => {
  const table: [RenderSegment[], RenderSegment[], boolean][] = [
    [[{ speech: "[TIME_SENSITIVE] It is 3." }], [{ speech: "It is 3." }], true],
    [[{ speech: " \n[TIME_SENSITIVE]\n\nIt is 3." }], [{ speech: "It is 3." }], true],
    [
      [{ cues: CUES }, { cues: CUES, speech: "[TIME_SENSITIVE]" }, { speech: "It is 3." }],
      [{ cues: CUES }, { cues: CUES, speech: "" }, { speech: "It is 3." }],
      true,
    ],
    [
      [{ speech: "It is 3." }, { speech: "[TIME_SENSITIVE] Go." }],
      [{ speech: "It is 3." }, { speech: "[TIME_SENSITIVE] Go." }],
      false,
    ],
    [[{ speech: "Say [TIME_SENSITIVE]." }], [{ speech: "Say [TIME_SENSITIVE]." }], false],
    [[{ cues: CUES }], [{ cues: CUES }], false],
    [[], [], false],
  ];

  expect(table.map(([segments]) => takeTimeSensitive(segments))).toEqual(
    table.map(([, segments, timeSensitive]) => ({ segments, timeSensitive })),
  );
});
