/**
 * Cuts a line of display text into closed sentences: each one's raw markdown slice and the words the voice says.
 */

import { createSentenceSegmenter } from "./sentence-segmenter";
import { type BlockPart, createBlockSplitter } from "./split-blocks";
import { createEmojiStripper } from "./strip-emoji";
import { createLinkStripper, type LinkSpan } from "./strip-links";

export interface SpeechSentence {
  /** The raw markdown, a link's `](url)` kept with its label. */
  slice: string;
  /** The words the voice says: the link labels only, no emoji. Empty for a unit that is shown and not spoken. */
  spoken: string;
}

export interface SpeechSentences {
  /** One delta in; the sentences it closed, in order. */
  push(delta: string): SpeechSentence[];
  /** The line's end: the sentences its rest closes, in order. */
  flush(): SpeechSentence[];
  /** The spoken text no sentence has closed yet, for a cut's unspoken part. */
  held(): string;
}

interface Run {
  push(text: string): SpeechSentence[];
  flush(): SpeechSentence[];
  held(): string;
  /** The display text no sentence has claimed yet. */
  tail(): string;
}

// One stretch of spoken text cut into sentences; a block starts a fresh run.
function createRun(): Run {
  const links = createLinkStripper();
  const segmenter = createSentenceSegmenter();

  // The line's display text, its spoken text, and the raw index of every spoken character.
  let rawLine = "";
  let spoken = "";
  const rawAt: number[] = [];
  const spans: LinkSpan[] = [];
  // Where the next sentence starts searching in `spoken`, and where it starts in either text.
  let spokenAt = 0;
  let returnedAt = 0;
  let sliceAt = 0;
  // A sentence whose cut fell inside a link's label waits here for the sentence it joins.
  let pending: { speakingAt: number } | null = null;

  // One closed sentence out; while a cut joins, it waits and nothing is returned.
  function take(sentence: string, last: boolean): SpeechSentence | null {
    const at = spoken.indexOf(sentence, spokenAt);
    spokenAt = at + sentence.length;
    pending ??= { speakingAt: at };
    const endOfSpeech = rawAt[spokenAt - 1] + 1;
    // Only a cut strictly inside a link's span is not taken: the sentence joins the next one.
    if (!last && spans.some((span) => span.start < endOfSpeech && endOfSpeech < span.end)) {
      return null;
    }
    const end = last ? rawLine.length : endOfSpeech;
    const out = {
      slice: rawLine.slice(sliceAt, end),
      spoken: spoken.slice(pending.speakingAt, spokenAt),
    };
    sliceAt = end;
    returnedAt = spokenAt;
    pending = null;
    return out;
  }

  return {
    push(delta) {
      rawLine += delta;
      const stripped = links.push(delta);
      rawAt.push(...stripped.raw);
      spans.push(...stripped.links);
      spoken += stripped.text;
      const out: SpeechSentence[] = [];
      for (const sentence of segmenter.push(stripped.text)) {
        const closed = take(sentence, false);
        if (closed) out.push(closed);
      }
      return out;
    },

    flush() {
      const out: SpeechSentence[] = [];
      // A held-back `[…` that never became a link is spoken as written.
      const tail = links.flush();
      if (tail.text !== "") {
        rawAt.push(...tail.raw);
        spans.push(...tail.links);
        spoken += tail.text;
        for (const sentence of segmenter.push(tail.text)) {
          const closed = take(sentence, false);
          if (closed) out.push(closed);
        }
      }
      const rest = segmenter.flush();
      const closed = rest === null ? null : take(rest, true);
      if (closed) out.push(closed);
      else if (pending !== null) {
        // The sentence a link cut joined is the line's last.
        out.push({
          slice: rawLine.slice(sliceAt),
          spoken: spoken.slice(pending.speakingAt).trim(),
        });
        sliceAt = rawLine.length;
        returnedAt = spoken.length;
        pending = null;
      }
      return out;
    },

    held() {
      return spoken.slice(returnedAt).trim();
    },

    tail() {
      return rawLine.slice(sliceAt);
    },
  };
}

export function createSpeechSentences(): SpeechSentences {
  const stripper = createEmojiStripper();
  const splitter = createBlockSplitter();
  let run = createRun();

  function consume(part: BlockPart, out: SpeechSentence[]): void {
    if (part.spoken) {
      out.push(...run.push(part.text));
      return;
    }
    out.push(...run.flush());
    out.push({ slice: run.tail() + part.text, spoken: "" });
    run = createRun();
  }

  return {
    push(delta) {
      const out: SpeechSentence[] = [];
      for (const part of splitter.push(stripper.push(delta))) consume(part, out);
      return out;
    },

    flush() {
      const out: SpeechSentence[] = [];
      // The emoji carry is all emoji: it is shown nowhere and said nowhere.
      const rest = stripper.flush();
      for (const part of splitter.push(rest)) consume(part, out);
      for (const part of splitter.flush()) consume(part, out);
      out.push(...run.flush());
      return out;
    },

    held() {
      return run.held();
    },
  };
}
