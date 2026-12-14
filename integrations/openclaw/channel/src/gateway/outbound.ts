// Sends OpenClaw routes to a `yui:<chat_id>` target, handed to the turns of the account that is running.
import type { ChannelOutboundAdapter, ReplyPayload } from "openclaw/plugin-sdk/core";
import { questionGatewayRuntime } from "openclaw/plugin-sdk/question-gateway-runtime";
import { openQuestion } from "../asks/question-ask.js";
import { chatOf } from "../channel/target.js";
import type { Turns } from "../turns/turns.js";
import { runningAccount } from "./running.js";

/** The account and chat a send names, as both outbound adapters resolve them. */
function target(ctx: { accountId?: string | null; to: string }): { turns: Turns; chatId: string } {
  const running = runningAccount(ctx.accountId);
  const chatId = chatOf(ctx.to);
  if (!running) throw new Error("YUI is not running");
  if (!chatId) throw new Error(`YUI target names no chat: ${ctx.to}`);
  return { turns: running.turns, chatId };
}

export const sendText: NonNullable<ChannelOutboundAdapter["sendText"]> = async (ctx) => {
  const { turns, chatId } = target(ctx);
  return { channel: "yui", messageId: turns.outbound(chatId, ctx.text, ctx.sessionKey) };
};

/**
 * Opens the Ask a reply payload names: the questionId when the Ask went out, false when its text must
 * go out instead, undefined when the payload names no question.
 */
export async function presentQuestion(
  accountId: string | null | undefined,
  chatId: string,
  payload: Pick<ReplyPayload, "channelData">,
): Promise<string | false | undefined> {
  const questionId = questionGatewayRuntime.readAskUserQuestionId(payload);
  if (!questionId) return undefined;
  const running = runningAccount(accountId);
  return running && (await openQuestion(running.asks, running.questions, chatId, questionId, running.log)) ? questionId : false;
}

export const sendPayload: NonNullable<ChannelOutboundAdapter["sendPayload"]> = async (ctx) => {
  const { turns, chatId } = target(ctx);
  const questionId = await presentQuestion(ctx.accountId, chatId, ctx.payload);
  if (questionId) return { channel: "yui", messageId: questionId };
  const text = typeof ctx.payload.text === "string" ? ctx.payload.text : "";
  return { channel: "yui", messageId: text ? turns.outbound(chatId, text, ctx.sessionKey) : "" };
};
