// Reply text as push frames: sentences as `speech`, replies as `render` with their cues, failures, turn ends, and the runs the backend starts.
import type { Cues } from "../express/cues.js";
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

  constructor(
    private readonly chats: Chats,
    private readonly cues: Cues,
  ) {}

  /** A `speech` frame is never held; false when it could not go out, and its cues stay waiting. */
  speak(chatId: string, turnId: string, sentence: string): boolean {
    const placements = this.cues.opening(chatId, sentence);
    const segment = { cues: placements.map((placement) => placement.cue), speech: sentence };
    const sent = this.chats.trySend(chatId, { type: "speech", turn_id: turnId, segments: [segment] });
    if (sent) this.cues.take(chatId, placements);
    return sent;
  }

  /** A turn's reply; a `finished` one carries every cue still waiting, one sent mid-turn only the cues it names. */
  render(chatId: string, turnId: string, text: string, finished: boolean): void {
    this.chats.send(chatId, renderFrame(turnId, this.cues.segments(chatId, text, finished)));
  }

  /** Cues no sentence claimed still play, on a segment with no speech. */
  flushCues(chatId: string, turnId: string): void {
    const rest = this.cues.rest(chatId);
    if (rest.length) this.chats.send(chatId, renderFrame(turnId, [{ cues: rest.map((placement) => placement.cue), speech: "" }]));
  }

  dropCues(chatId: string): void {
    this.cues.rest(chatId);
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
    this.chats.send(chatId, renderFrame(turnId, segmentsOf(text)));
    this.end(chatId, turnId);
    return turnId;
  }
}
