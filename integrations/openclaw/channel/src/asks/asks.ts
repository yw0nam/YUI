// The open Asks of each chat: core question records mapped to ask frames, their answers, ends and replays.
import { questionGatewayRuntime } from "openclaw/plugin-sdk/question-gateway-runtime";
import type { QuestionClient, QuestionRecord } from "../gateway/questions.js";
import { answerToRecord, recordToAsk } from "./mapping.js";
import type { Chats } from "../transport/chats.js";
import { fitFrame, type Frame } from "../transport/frames.js";

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

type Entry = {
  record: QuestionRecord;
  frame: Frame;
  /** The client's answer is being resolved; a second answer waits for nothing and a finalize holds ask_end. */
  resolving: boolean;
  /** The record ended while the answer was in flight; its resolve failing then closes the Ask toward the client. */
  finalized: boolean;
};

export class Asks {
  private readonly entries = new Map<string, Map<string, Entry>>();
  /** Bumped per reset; an open whose record read started before it dies without reaching the client. */
  private readonly resets = new Map<string, number>();

  constructor(
    private readonly questions: QuestionClient,
    private readonly chats: Chats,
    private readonly log?: { warn?: (message: string) => void; info?: (message: string) => void },
  ) {}

  /** Presents the question record as one Ask; false leaves the question to the text path. */
  async open(chatId: string, questionId: string): Promise<boolean> {
    if (!this.chats.accepts(chatId, "ask")) return false;
    // The second delivery of a question this chat already holds leaves the Ask exactly as it is.
    if (this.entries.get(chatId)?.has(questionId)) return true;
    const generation = this.resets.get(chatId) ?? 0;
    let record: QuestionRecord;
    try {
      record = await this.questions.get(questionId);
    } catch (error) {
      this.log?.warn?.(`yui: question ${questionId} stays text: ${message(error)}`);
      return false;
    }
    const frame = recordToAsk(record);
    // An ask frame that cannot go out whole would drop the question silently; the text path carries it instead.
    if (!frame || fitFrame(frame) === null) return false;
    if ((this.resets.get(chatId) ?? 0) !== generation) {
      // A reset raced the read: the question dies without reaching the client.
      this.questions.cancel(questionId).catch((error: unknown) => {
        this.log?.warn?.(`yui: could not cancel question ${questionId}: ${message(error)}`);
      });
      return true;
    }
    const chat = this.entries.get(chatId) ?? new Map();
    this.entries.set(chatId, chat);
    chat.set(questionId, { record, frame, resolving: false, finalized: false });
    // The SDK finalizes an already-terminal record inside the registration, so the frame goes first.
    this.chats.trySend(chatId, frame);
    questionGatewayRuntime.registerChannelDelivery({
      questionId,
      deliveryId: `yui:${questionId}`,
      finalize: (statusLine) => this.finalize(chatId, questionId, statusLine),
    });
    return true;
  }

  /** Resolves the record one Answer names; a refused Answer or a failed resolve leaves the Ask open. */
  handle(chatId: string, frame: Frame): void {
    if (frame.type !== "answer") return;
    const chat = this.entries.get(chatId);
    const questionId = typeof frame.ask_id === "string" ? frame.ask_id : "";
    const entry = questionId ? chat?.get(questionId) : undefined;
    if (!chat || !entry) {
      this.log?.warn?.(`yui: an answer named no open Ask chat=${chatId} ask_id=${JSON.stringify(questionId)}`);
      return;
    }
    if (entry.resolving) return;
    const answers = answerToRecord(frame.answers, entry.record);
    if (!answers || Date.now() > entry.record.expiresAtMs) {
      this.log?.warn?.(`yui: refused an answer chat=${chatId} ask_id=${JSON.stringify(questionId)}`);
      return;
    }
    entry.resolving = true;
    void this.questions.resolve(questionId, answers, `yui:${chatId}`).then(
      () => {
        if (chat.get(questionId) === entry) chat.delete(questionId);
      },
      (error: unknown) => {
        this.log?.warn?.(`yui: question ${questionId} stays open: ${message(error)}`);
        if (entry.finalized) this.endAsk(chatId, questionId, entry);
        else if (chat.get(questionId) === entry) entry.resolving = false;
      },
    );
  }

  /** The record ended: an in-flight answer keeps the Ask quiet, any other end closes it toward the client. */
  private finalize(chatId: string, questionId: string, statusLine: string): void {
    const chat = this.entries.get(chatId);
    const entry = chat?.get(questionId);
    if (!chat || !entry) return;
    if (entry.resolving) {
      entry.finalized = true;
      chat.delete(questionId);
      return;
    }
    this.log?.info?.(`yui: question ${questionId} ${statusLine.toLowerCase()} chat=${chatId}`);
    this.endAsk(chatId, questionId, entry);
  }

  /** Closes one Ask toward the client: dropped, then an ask_end for a chat that accepts it. */
  private endAsk(chatId: string, questionId: string, entry: Entry): void {
    const chat = this.entries.get(chatId);
    if (chat?.get(questionId) === entry) chat.delete(questionId);
    if (this.chats.accepts(chatId, "ask_end")) this.chats.trySend(chatId, { type: "ask_end", ask_id: questionId });
  }

  /** Sends the chat's unexpired Asks again on a fresh connection, dropping the expired ones. */
  replay(chatId: string): void {
    if (!this.chats.accepts(chatId, "ask")) return;
    const chat = this.entries.get(chatId);
    if (!chat) return;
    for (const [questionId, entry] of chat) {
      // The client already answered this one; a re-sent card would sit unanswered with no ask_end coming.
      if (entry.resolving) continue;
      if (entry.record.expiresAtMs <= Date.now()) {
        chat.delete(questionId);
        continue;
      }
      this.chats.trySend(chatId, entry.frame);
    }
  }

  /** Cancels every open Ask of the chat; an open still reading its record cancels once the read lands. */
  reset(chatId: string): void {
    this.resets.set(chatId, (this.resets.get(chatId) ?? 0) + 1);
    const chat = this.entries.get(chatId);
    if (!chat) return;
    this.entries.set(chatId, new Map());
    for (const [questionId, entry] of chat) {
      this.questions.cancel(questionId).catch((error: unknown) => {
        this.log?.warn?.(`yui: could not cancel question ${questionId}: ${message(error)}`);
      });
      this.endAsk(chatId, questionId, entry);
    }
  }
}
