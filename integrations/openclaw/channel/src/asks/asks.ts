// The open Asks of each chat: core question records mapped to ask frames, their answers, ends and replays.
import type { QuestionClient, QuestionRecord } from "../gateway/questions.js";
import { answerToRecord, recordToAsk } from "./mapping.js";
import type { Chats } from "../transport/chats.js";
import type { Frame } from "../transport/frames.js";

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class Asks {
  private readonly entries = new Map<string, Map<string, { record: QuestionRecord; frame: Frame }>>();

  constructor(
    private readonly questions: QuestionClient,
    private readonly chats: Chats,
    private readonly log?: { warn?: (message: string) => void },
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
    chat.set(questionId, { record, frame });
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
    const answers = answerToRecord(frame.answers, entry.record);
    if (!answers || Date.now() > entry.record.expiresAtMs) {
      this.log?.warn?.(`yui: refused an answer chat=${chatId} ask_id=${JSON.stringify(questionId)}`);
      return;
    }
    void this.questions.resolve(questionId, answers, `yui:${chatId}`).then(
      () => {
        if (chat.get(questionId)) chat.delete(questionId);
      },
      (error: unknown) => {
        // The record's own end reaches finalize and closes the Ask toward the client.
        this.log?.warn?.(`yui: question ${questionId} stays open: ${message(error)}`);
      },
    );
  }
}
