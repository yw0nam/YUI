// Sends OpenClaw routes to a `yui:<chat_id>` target, handed to the turns of the account that is running.
import type { ChannelOutboundAdapter } from "openclaw/plugin-sdk/core";
import { chatOf } from "../channel/target.js";
import { runningAccount } from "./running.js";

export const sendText: NonNullable<ChannelOutboundAdapter["sendText"]> = async (ctx) => {
  const turns = runningAccount(ctx.accountId)?.turns;
  const chatId = chatOf(ctx.to);
  if (!turns) throw new Error("YUI is not running");
  if (!chatId) throw new Error(`YUI target names no chat: ${ctx.to}`);
  return { channel: "yui", messageId: turns.outbound(chatId, ctx.text, ctx.sessionKey) };
};
