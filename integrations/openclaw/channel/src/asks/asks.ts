// The open Asks of each chat: their ask frames, their answers, their ends, reset and replay.
import { message } from "./questions.js";
import type { ApprovalKind } from "./approval-ask.js";
import type { Chats } from "../transport/chats.js";
import { fitFrame, type Frame } from "../transport/frames.js";

/** What resolving an answer does to the Ask: close it quietly, close it with an ask_end, or keep it open. */
export type AskOutcome = "close" | "end" | "keep";

export type AskEntry = {
  frame: Frame;
  deadline: number;
  /** Applies the client's answers; a rejection is a resolve that may be retried. */
  resolve: (answers: unknown) => Promise<AskOutcome>;
  /** Ends the record this Ask stands for; a chat reset calls it. */
  cancel?: () => void;
  /** Runs once the frame is stored and sent, registering the record's own end. */
  opened?: () => void;
  /** The Gateway approval this Ask carries, when it is an approval. */
  approval?: { kind: ApprovalKind };
};

type Entry = AskEntry & {
  resolving: boolean;
  /** The record ended while the resolve was in flight; a failed resolve then sends the ask_end. */
  finalized: boolean;
};

export class Asks {
  private readonly entries = new Map<string, Map<string, Entry>>();
  /** Bumped per reset; an open whose record read started before it dies without reaching the client. */
  private readonly resets = new Map<string, number>();

  constructor(
    private readonly chats: Chats,
    private readonly log?: { warn?: (message: string) => void; info?: (message: string) => void },
  ) {}

  /** Whether the chat's latest hello accepts an Ask. */
  accepts(chatId: string): boolean {
    return this.chats.accepts(chatId, "ask");
  }

  /** Whether the chat accepts an Ask and this frame fits the wire. */
  canSend(chatId: string, frame: Frame): boolean {
    return this.accepts(chatId) && fitFrame(frame) !== null;
  }

  /** Whether the chat holds an open Ask for that Gateway approval kind. */
  holdsApproval(chatId: string, kind: ApprovalKind): boolean {
    const chat = this.entries.get(chatId);
    if (!chat) return false;
    for (const entry of chat.values()) if (entry.approval?.kind === kind) return true;
    return false;
  }

  /** Opens the built Ask; false leaves its record to the text path. */
  async open(chatId: string, askId: string, build: () => Promise<AskEntry | null>): Promise<boolean> {
    if (!this.accepts(chatId)) return false;
    // The second delivery of an Ask this chat already holds leaves it exactly as it is.
    if (this.entries.get(chatId)?.has(askId)) return true;
    const generation = this.resets.get(chatId) ?? 0;
    const entry = await build();
    // An ask frame that cannot go out whole would drop the record silently; the text path carries it instead.
    if (!entry || fitFrame(entry.frame) === null) return false;
    if ((this.resets.get(chatId) ?? 0) !== generation) {
      // A reset raced the build: the record dies without reaching the client.
      entry.cancel?.();
      return true;
    }
    const chat = this.entries.get(chatId) ?? new Map();
    this.entries.set(chatId, chat);
    chat.set(askId, { ...entry, resolving: false, finalized: false });
    this.chats.trySend(chatId, entry.frame);
    entry.opened?.();
    return true;
  }

  /** Resolves the record one Answer names; a refused Answer or a failed resolve leaves the Ask open. */
  handle(chatId: string, frame: Frame): void {
    if (frame.type !== "answer") return;
    const chat = this.entries.get(chatId);
    const askId = typeof frame.ask_id === "string" ? frame.ask_id : "";
    const entry = askId ? chat?.get(askId) : undefined;
    if (!chat || !entry) {
      this.log?.warn?.(`yui: an answer named no open Ask chat=${chatId} ask_id=${JSON.stringify(askId)}`);
      return;
    }
    if (entry.resolving) return;
    if (Date.now() > entry.deadline) {
      this.log?.warn?.(`yui: refused an answer chat=${chatId} ask_id=${JSON.stringify(askId)}`);
      return;
    }
    entry.resolving = true;
    void entry.resolve(frame.answers).then(
      (outcome) => {
        if (outcome === "keep") {
          this.log?.warn?.(`yui: refused an answer chat=${chatId} ask_id=${JSON.stringify(askId)}`);
          if (chat.get(askId) === entry) {
            entry.resolving = false;
            // The client dropped its card when it answered; the stored frame replaces it in place.
            this.chats.trySend(chatId, entry.frame);
          }
          return;
        }
        if (chat.get(askId) === entry) chat.delete(askId);
        if (outcome === "end") this.sendEnd(chatId, askId);
      },
      (error: unknown) => {
        this.log?.warn?.(`yui: ask ${askId} stays open: ${message(error)}`);
        if (entry.finalized) this.end(chatId, askId, entry);
        else if (chat.get(askId) === entry) {
          entry.resolving = false;
          // The client dropped its card when it answered; the stored frame replaces it in place.
          this.chats.trySend(chatId, entry.frame);
        }
      },
    );
  }

  /** The record ended: an in-flight answer keeps the Ask quiet, any other end closes it toward the client. */
  finish(chatId: string, askId: string, statusLine: string): void {
    const chat = this.entries.get(chatId);
    const entry = chat?.get(askId);
    if (!chat || !entry) return;
    if (entry.resolving) {
      entry.finalized = true;
      chat.delete(askId);
      return;
    }
    this.log?.info?.(`yui: ask ${askId} ${statusLine.toLowerCase()} chat=${chatId}`);
    this.end(chatId, askId, entry);
  }

  /** Closes one Ask toward the client: dropped, then an ask_end for a chat that accepts it. */
  private end(chatId: string, askId: string, entry: Entry): void {
    const chat = this.entries.get(chatId);
    if (chat?.get(askId) === entry) chat.delete(askId);
    this.sendEnd(chatId, askId);
  }

  private sendEnd(chatId: string, askId: string): void {
    if (this.chats.accepts(chatId, "ask_end")) this.chats.trySend(chatId, { type: "ask_end", ask_id: askId });
  }

  /** Sends the chat's unexpired Asks again on a fresh connection, dropping the expired ones. */
  replay(chatId: string): void {
    if (!this.accepts(chatId)) return;
    const chat = this.entries.get(chatId);
    if (!chat) return;
    for (const [askId, entry] of chat) {
      // The client already answered this one; a re-sent card would sit unanswered with no ask_end coming.
      if (entry.resolving) continue;
      if (entry.deadline <= Date.now()) {
        chat.delete(askId);
        continue;
      }
      this.chats.trySend(chatId, entry.frame);
    }
  }

  /** Cancels every open Ask of the chat; an open still building cancels once the build lands. */
  reset(chatId: string): void {
    this.resets.set(chatId, (this.resets.get(chatId) ?? 0) + 1);
    const chat = this.entries.get(chatId);
    if (!chat) return;
    this.entries.set(chatId, new Map());
    for (const [askId, entry] of chat) {
      entry.cancel?.();
      this.end(chatId, askId, entry);
    }
  }
}
