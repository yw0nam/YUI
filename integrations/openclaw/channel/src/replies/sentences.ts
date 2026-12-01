// Reply text cut into sentences at terminators and newlines, each terminator staying with its sentence.
import type { Segment } from "../transport/frames.js";

// A CJK terminator closes a sentence on its own; an ASCII one only before whitespace or the end, so a decimal point does not cut.
const ASCII_TERMINATORS = ".!?";
const CJK_TERMINATORS = "。！？";
const TERMINATORS = ASCII_TERMINATORS + CJK_TERMINATORS;

function endsSentence(text: string, index: number): boolean {
  const char = text[index];
  if (CJK_TERMINATORS.includes(char)) return true;
  if (!ASCII_TERMINATORS.includes(char)) return false;
  return index + 1 >= text.length || /\s/.test(text[index + 1]);
}

/** The sentences `text` closes and where the text after them starts; text not `complete` closes none at its end, where a terminator run may still grow. */
function split(text: string, complete: boolean): [string[], number] {
  const sentences: string[] = [];
  let start = 0;
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === "\n") {
      sentences.push(text.slice(start, index));
      index += 1;
      start = index;
      continue;
    }
    if (TERMINATORS.includes(char) && (complete || index + 1 < text.length) && endsSentence(text, index)) {
      while (index + 1 < text.length && TERMINATORS.includes(text[index + 1])) index += 1;
      if (!complete && index + 1 >= text.length) break;
      index += 1;
      sentences.push(text.slice(start, index));
      start = index;
      continue;
    }
    index += 1;
  }
  return [sentences, start];
}

const spoken = (sentences: string[]) => sentences.map((sentence) => sentence.trim()).filter(Boolean);

export function splitSentences(text: string): string[] {
  const [sentences, start] = split(text, true);
  return spoken([...sentences, text.slice(start)]);
}

/** The sentences of text still being written that no later character can change, and the length of `text` they cover. */
export function splitFinished(text: string): [string[], number] {
  const [sentences, start] = split(text, false);
  return [spoken(sentences), start];
}

/** One segment per sentence; text with no sentence, such as "", is one segment. */
export function sentenceSegments(text: string): Segment[] {
  const sentences = splitSentences(text);
  return (sentences.length ? sentences : [text]).map((speech) => ({ cues: [], speech }));
}
