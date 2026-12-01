// Reply text as push frames: sentences as `speech`, replies as `render`, failures, turn ends, and the runs the backend starts.
import type { Chats } from "../transport/chats.js";
import { renderFrame } from "../transport/frames.js";
import { splitSentences } from "./sentences.js";

/** One segment per sentence; text with no sentence, such as "" or `[SILENT]`, goes as it is. */
function segmentsOf(text: string) {
  const sentences = splitSentences(text);
  return (sentences.length ? sentences : [text]).map((speech) => ({ cues: [], speech }));
}

export class Replies {
  // The gateway start time keeps minted ids from repeating across restarts; client ids are digits only, so they never collide.
  private readonly startedAt = Date.now();
  private minted = 0;

  constructor(private readonly chats: Chats) {}

  /** A `speech` frame is never held; false when it could not go out. */
  speak(chatId: string, turnId: string, sentence: string): boolean {
    return this.chats.trySend(chatId, { type: "speech", turn_id: turnId, segments: [{ cues: [], speech: sentence }] });
  }

  render(chatId: string, turnId: string, text: string): void {
    this.chats.send(chatId, renderFrame(turnId, segmentsOf(text)));
  }

  fail(chatId: string, turnId: string, message: string): void {
    this.chats.send(chatId, { type: "error", turn_id: turnId, message: message.split(/\s+/).join(" ").trim() });
  }

  end(chatId: string, turnId: string): void {
    this.chats.send(chatId, { type: "turn_end", turn_id: turnId });
  }

  /** A reply no turn of the client asked for, under an id of its own; returns that id. */
  started(chatId: string, text: string): string {
    this.minted += 1;
    const turnId = `openclaw-${this.startedAt}-${this.minted}`;
    this.render(chatId, turnId, text);
    this.end(chatId, turnId);
    return turnId;
  }
}
