// WebSocket frames for a chat's replies: sentences as `speech`, replies as `render`, failures, turn ends, and the runs the backend starts.
import type { Chats } from "../transport/chats.js";
import { renderFrame, type Segment } from "../transport/frames.js";
import { sentenceSegments } from "./sentences.js";

export class Replies {
  // The gateway start time keeps minted ids from repeating across restarts; client ids are digits only, so they never collide.
  private readonly startedAt = Date.now();
  private minted = 0;

  constructor(private readonly chats: Chats) {}

  /** A `speech` frame is never held; false when it could not go out. */
  speak(chatId: string, turnId: string, sentence: string, cues: Segment["cues"]): boolean {
    return this.chats.trySend(chatId, { type: "speech", turn_id: turnId, segments: [{ cues, speech: sentence }] });
  }

  render(chatId: string, turnId: string, segments: Segment[]): void {
    this.chats.send(chatId, renderFrame(turnId, segments));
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
    this.chats.send(chatId, renderFrame(turnId, sentenceSegments(text)));
    this.end(chatId, turnId);
    return turnId;
  }
}
