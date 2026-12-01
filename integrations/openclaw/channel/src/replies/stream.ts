// One run's reply as OpenClaw streams it: the sentences each cumulative snapshot finishes, and what a reply says past them.
import { splitFinished } from "./sentences.js";

// Whitespace takes no part in matching a reply against the spoken text.
const squash = (text: string) => text.replace(/\s+/g, "");

/** `text` after its first `count` non-whitespace characters. */
function past(text: string, count: number): string {
  let left = count;
  for (let index = 0; index < text.length; index += 1) {
    if (/\S/.test(text[index]) && --left === 0) return text.slice(index + 1);
  }
  return "";
}

export class ReplyStream {
  private snapshot = "";
  private cut = 0;
  private spoken = "";
  private stopped = false;

  /** The sentences a snapshot finishes; a snapshot that does not extend the last one stops the stream. */
  feed(snapshot: string): string[] {
    if (this.stopped) return [];
    if (!snapshot.startsWith(this.snapshot)) {
      this.stopped = true;
      return [];
    }
    this.snapshot = snapshot;
    const [sentences, end] = splitFinished(snapshot.slice(this.cut));
    this.cut += end;
    return sentences;
  }

  spoke(sentence: string): void {
    this.spoken += squash(sentence);
  }

  /** A sentence that could not go out leaves the rest of the reply to its render. */
  stop(): void {
    this.stopped = true;
  }

  /** What a reply says past the sentences spoken so far; after a reply goes out, the run speaks only through renders. */
  unspoken(reply: string): string {
    const spoken = this.spoken;
    this.spoken = "";
    this.stopped = true;
    return spoken && squash(reply).startsWith(spoken) ? past(reply, spoken.length) : reply;
  }
}
