// Expression cues onto a reply's segments: each cue before the sentence the model named, the rest on sentences no cue claimed.
import { sentenceSegments } from "../replies/sentences.js";
import type { Segment } from "../transport/frames.js";
import type { Cue } from "./gate.js";

/** One gated cue and the opening words of the sentence the model placed it before. */
export type Placement = { cue: Cue; sentence: string };

const normalize = (text: string) => text.split(/\s+/).filter(Boolean).join(" ").toLowerCase();

/** The cues a sentence sent on its own takes: every one whose hint opens it, else the first that names no sentence. */
export function openingCues(sentence: string, placements: Placement[]): Placement[] {
  const spoken = normalize(sentence);
  const opened = placements.filter((p) => normalize(p.sentence) && spoken.startsWith(normalize(p.sentence)));
  if (opened.length) return opened;
  const free = placements.find((p) => !normalize(p.sentence));
  return free ? [free] : [];
}

/** The segment a hint names: the first one it opens, else the first one holding it. */
function match(segments: Segment[], hint: string): number {
  const wanted = normalize(hint);
  if (!wanted) return -1;
  const normalized = segments.map((segment) => normalize(segment.speech));
  const opened = normalized.findIndex((sentence) => sentence.startsWith(wanted));
  return opened >= 0 ? opened : normalized.findIndex((sentence) => sentence.includes(wanted));
}

/** Puts each cue on the segment its hint names; returns the cues no segment took. */
function placeNamed(segments: Segment[], placements: Placement[]): Placement[] {
  return placements.filter((placement) => {
    const index = match(segments, placement.sentence);
    if (index >= 0) segments[index].cues.push(placement.cue);
    return index < 0;
  });
}

/** Puts the cues on segments no cue claimed, one each in order, the rest on the last segment. */
function placeFree(segments: Segment[], placements: Placement[]): void {
  const free = segments.flatMap((segment, index) => (segment.cues.length ? [] : [index]));
  placements.forEach((placement, offset) => {
    segments[free[offset] ?? segments.length - 1].cues.push(placement.cue);
  });
}

/** A finished reply: every sentence, carrying every cue. */
export function replySegments(text: string, placements: Placement[]): Segment[] {
  const segments = sentenceSegments(text);
  placeFree(segments, placeNamed(segments, placements));
  return segments;
}

/** A reply sent mid-turn: its sentences carry the cues they are named by and the cues that name none; a cue naming another sentence waits for what comes after. */
export function sendSegments(text: string, placements: Placement[]): [Segment[], Placement[]] {
  const segments = sentenceSegments(text);
  const unplaced = placeNamed(segments, placements);
  placeFree(segments, unplaced.filter((placement) => !normalize(placement.sentence)));
  return [segments, unplaced.filter((placement) => normalize(placement.sentence))];
}
