// Sends OpenClaw routes to a `yui:<chat_id>` target, handed to the turns of the account that is running.
import type { ChannelOutboundAdapter } from "openclaw/plugin-sdk/core";
import { questionGatewayRuntime } from "openclaw/plugin-sdk/question-gateway-runtime";
import { type Asks } from "../asks/asks.js";
import { chatOf } from "../channel/target.js";
import type { Turns } from "../turns/turns.js";
import { runningAccount } from "./running.js";

/** The account and chat a send names, as both outbound adapters resolve them. */
function target(ctx: { accountId?: string | null; to: string }): { turns: Turns; asks: Asks; chatId: string } {
  const running = runningAccount(ctx.accountId);
  const chatId = chatOf(ctx.to);
  if (!running) throw new Error("YUI is not running");
  if (!chatId) throw new Error(`YUI target names no chat: ${ctx.to}`);
  return { turns: running.turns, asks: running.asks, chatId };
}

export const sendText: NonNullable<ChannelOutboundAdapter["sendText"]> = async (ctx) => {
  const { turns, chatId } = target(ctx);
  return { channel: "yui", messageId: turns.outbound(chatId, ctx.text, ctx.sessionKey) };
};

export const sendPayload: NonNullable<ChannelOutboundAdapter["sendPayload"]> = async (ctx) => {
  const { turns, asks, chatId } = target(ctx);
  const questionId = questionGatewayRuntime.readAskUserQuestionId(ctx.payload);
  if (questionId && (await asks.open(chatId, questionId))) return { channel: "yui", messageId: questionId };
  const text = typeof ctx.payload.text === "string" ? ctx.payload.text : "";
  return { channel: "yui", messageId: text ? turns.outbound(chatId, text, ctx.sessionKey) : "" };
};
