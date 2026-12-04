// The open Asks of each chat: core question records mapped to ask frames, their answers, ends and replays.
import { questionGatewayRuntime } from "openclaw/plugin-sdk/question-gateway-runtime";
import type { QuestionClient, QuestionRecord } from "../gateway/questions.js";
import { answerToRecord, recordToAsk } from "./mapping.js";
import type { Chats } from "../transport/chats.js";
import type { Frame } from "../transport/frames.js";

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

  constructor(
    private readonly questions: QuestionClient,
    private readonly chats: Chats,
    private readonly log?: { warn?: (message: string) => void; info?: (message: string) => void },
  ) {}

  /** Presents the question record as one Ask; false leaves the question to the text path. */
  async open(chatId: string, questionId: string): Promise<boolean> {
    if (!this.chats.accepts(chatId, "ask")) return false;
    let record: QuestionRecord;
    try {
      record = await this.questions.get(questionId);
    } catch (error) {
      this.log?.warn?.(`yui: question ${questionId} stays text: ${message(error)}`);
      return false;
    }
    const frame = recordToAsk(record);
    if (!frame) return false;
    const chat = this.entries.get(chatId) ?? new Map();
    this.entries.set(chatId, chat);
    chat.set(questionId, { record, frame, resolving: false, finalized: false });
    questionGatewayRuntime.registerChannelDelivery({
      questionId,
      deliveryId: `yui:${questionId}`,
      finalize: (statusLine) => this.finalize(chatId, questionId, statusLine),
    });
    this.chats.trySend(chatId, frame);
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
}
