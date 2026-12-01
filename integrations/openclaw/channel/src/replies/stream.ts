// One run's reply as OpenClaw streams it: the sentences each cumulative snapshot finishes, and what a reply adds to what the run has said.
import { splitFinished } from "./sentences.js";

// Whitespace takes no part in matching a reply against what was said.
const squash = (text: string) => text.replace(/\s+/g, "");

/** `text` after its first `count` non-whitespace characters. */
function past(text: string, count: number): string {
  if (count === 0) return text;
  let left = count;
  for (let index = 0; index < text.length; index += 1) {
    if (/\S/.test(text[index]) && --left === 0) return text.slice(index + 1);
  }
  return "";
}

export class ReplyStream {
  private snapshot = "";
  /** How much of the snapshot the sentence cutter has taken. */
  private consumed = 0;
  /** Everything the run has sent, as speech or render, squashed. */
  private said = "";
  private speaking = true;

  /** The sentences a snapshot finishes; a snapshot that does not extend the last one ends the speaking. */
  feed(snapshot: string): string[] {
    if (!this.speaking) return [];
    if (!snapshot.startsWith(this.snapshot)) {
      this.speaking = false;
      return [];
    }
    this.snapshot = snapshot;
    const [sentences, end] = splitFinished(snapshot.slice(this.consumed));
    this.consumed += end;
    return sentences;
  }

  spoke(sentence: string): void {
    this.said += squash(sentence);
  }

  /** A sentence that could not go out leaves the rest of the reply to its render. */
  silence(): void {
    this.speaking = false;
  }

  /** What a reply adds to everything the run has said; after a reply goes out, the run speaks only through renders. */
  unsaid(reply: string): string {
    this.speaking = false;
    const whole = squash(reply);
    if (whole.startsWith(this.said)) {
      const rest = past(reply, this.said.length);
      this.said = whole;
      return rest;
    }
    this.said += whole;
    return reply;
  }
}
