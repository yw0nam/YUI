// A core question record as one Ask: its read, its frame, its answer, its cancel and its own end.
import { questionGatewayRuntime } from "openclaw/plugin-sdk/question-gateway-runtime";
import { answerToRecord, recordToAsk } from "./mapping.js";
import { message, type QuestionClient, type QuestionRecord } from "./questions.js";
import type { AskEntry, AskOutcome, Asks } from "./asks.js";
import type { Frame } from "../transport/frames.js";

type Log = { warn?: (message: string) => void } | undefined;

/** Opens the question record as one Ask; false leaves it to the text path. */
export function openQuestion(
  asks: Asks,
  questions: QuestionClient,
  chatId: string,
  questionId: string,
  log?: Log,
): Promise<boolean> {
  return asks.open(chatId, questionId, async (): Promise<AskEntry | null> => {
    let record: QuestionRecord;
    let frame: Frame | null;
    try {
      record = await questions.get(questionId);
      frame = recordToAsk(record);
    } catch (error) {
      log?.warn?.(`yui: question ${questionId} stays text: ${message(error)}`);
      return null;
    }
    if (!frame) return null;
    return {
      frame,
      deadline: record.expiresAtMs,
      resolve: (answers) => resolveQuestion(questions, questionId, chatId, record, answers),
      cancel: () => {
        questions.cancel(questionId).catch((error: unknown) => {
          log?.warn?.(`yui: could not cancel question ${questionId}: ${message(error)}`);
        });
      },
      opened: () => {
        questionGatewayRuntime.registerChannelDelivery({
          questionId,
          deliveryId: `yui:${questionId}`,
          finalize: (statusLine) => asks.finish(chatId, questionId, statusLine),
        });
      },
    };
  });
}

/** The client's Answer as the record's answer map; an Answer that breaks the contract keeps the Ask open. */
async function resolveQuestion(
  questions: QuestionClient,
  questionId: string,
  chatId: string,
  record: QuestionRecord,
  answers: unknown,
): Promise<AskOutcome> {
  const mapped = answerToRecord(answers, record);
  if (!mapped) return "keep";
  await questions.resolve(questionId, mapped, `yui:${chatId}`);
  return "close";
}