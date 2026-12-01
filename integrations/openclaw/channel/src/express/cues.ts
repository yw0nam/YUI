// Each YUI chat's generate_express cues not yet placed on speech, in the order the model listed them.
import type { Segment } from "../transport/frames.js";
import { buildSegments, openingCues, type Placement, placeMatched } from "./segments.js";

export class Cues {
  private readonly waiting = new Map<string, Placement[]>();

  add(chatId: string, placements: Placement[]): void {
    this.waiting.set(chatId, [...(this.waiting.get(chatId) ?? []), ...placements]);
  }

  /** The cues one streamed sentence opens with; `take` them once the sentence went out. */
  opening(chatId: string, sentence: string): Placement[] {
    return openingCues(sentence, this.waiting.get(chatId) ?? []);
  }

  take(chatId: string, placements: Placement[]): void {
    const held = this.waiting.get(chatId) ?? [];
    this.waiting.set(chatId, held.filter((placement) => !placements.includes(placement)));
  }

  /** A finished reply's segments carry every waiting cue; a reply sent mid-turn takes only the cues it names. Text with no sentence, such as "", is one segment. */
  segments(chatId: string, text: string, finished: boolean): Segment[] {
    const held = this.waiting.get(chatId) ?? [];
    if (finished) {
      this.waiting.delete(chatId);
      const segments = buildSegments(text, held);
      return segments.length ? segments : [{ cues: held.map((placement) => placement.cue), speech: text }];
    }
    const [segments, waiting] = placeMatched(text, held);
    this.waiting.set(chatId, waiting);
    return segments.length ? segments : [{ cues: [], speech: text }];
  }

  /** Takes the cues no sentence claimed. */
  rest(chatId: string): Placement[] {
    const held = this.waiting.get(chatId) ?? [];
    this.waiting.delete(chatId);
    return held;
  }
}
