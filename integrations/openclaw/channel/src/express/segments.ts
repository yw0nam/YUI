// Expression cues onto the sentences of a reply: each cue before the sentence the model named, the rest on sentences no cue claimed.
import { splitSentences } from "../replies/sentences.js";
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

/** The sentence a hint names: the first one it opens, else the first one holding it. */
function match(sentences: string[], hint: string): number {
  const wanted = normalize(hint);
  if (!wanted) return -1;
  const normalized = sentences.map(normalize);
  const opened = normalized.findIndex((sentence) => sentence.startsWith(wanted));
  return opened >= 0 ? opened : normalized.findIndex((sentence) => sentence.includes(wanted));
}

/** Segments carrying only the cues this text names, and the cues still waiting for theirs. */
export function placeMatched(text: string, placements: Placement[]): [Segment[], Placement[]] {
  const sentences = splitSentences(text);
  if (!sentences.length) return [[], [...placements]];
  const segments: Segment[] = sentences.map((speech) => ({ cues: [], speech }));
  const waiting: Placement[] = [];
  for (const placement of placements) {
    const index = match(sentences, placement.sentence);
    if (index < 0) waiting.push(placement);
    else segments[index].cues.push(placement.cue);
  }
  return [segments, waiting];
}

/** Every sentence of a finished reply, each carrying the cues that landed on it. */
export function buildSegments(text: string, placements: Placement[]): Segment[] {
  const [segments, waiting] = placeMatched(text, placements);
  if (!segments.length) return [];
  const free = segments.flatMap((segment, index) => (segment.cues.length ? [] : [index]));
  waiting.forEach((placement, offset) => {
    segments[free[offset] ?? segments.length - 1].cues.push(placement.cue);
  });
  return segments;
}
