// Each YUI chat's generate_express cues not yet placed on speech, in the order the model listed them.
import type { Segment } from "../transport/frames.js";
import { openingCues, type Placement, replySegments, sendSegments } from "./segments.js";

export class Cues {
  private readonly waiting = new Map<string, Placement[]>();

  record(chatId: string, placements: Placement[]): void {
    this.waiting.set(chatId, [...this.held(chatId), ...placements]);
  }

  /** The cues one streamed sentence opens with; `take` them once the sentence went out. */
  opening(chatId: string, sentence: string): Placement[] {
    return openingCues(sentence, this.held(chatId));
  }

  take(chatId: string, placements: Placement[]): void {
    this.waiting.set(chatId, this.held(chatId).filter((placement) => !placements.includes(placement)));
  }

  /** A finished reply's segments, carrying every waiting cue. */
  reply(chatId: string, text: string): Segment[] {
    return replySegments(text, this.rest(chatId));
  }

  /** A mid-turn send's segments, carrying the waiting cues it takes; the others keep waiting. */
  send(chatId: string, text: string): Segment[] {
    const [segments, waiting] = sendSegments(text, this.rest(chatId));
    this.waiting.set(chatId, waiting);
    return segments;
  }

  /** Takes every waiting cue. */
  rest(chatId: string): Placement[] {
    const held = this.held(chatId);
    this.waiting.delete(chatId);
    return held;
  }

  drop(chatId: string): void {
    this.waiting.delete(chatId);
  }

  private held(chatId: string): Placement[] {
    return this.waiting.get(chatId) ?? [];
  }
}
