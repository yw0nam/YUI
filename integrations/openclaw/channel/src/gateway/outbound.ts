// Sends OpenClaw routes to a `yui:<chat_id>` target, handed to the turns of the account that is running.
import type { ChannelOutboundAdapter } from "openclaw/plugin-sdk/core";
import { DEFAULT_ACCOUNT_ID } from "../channel/account.js";
import { chatOfTarget } from "../channel/target.js";
import type { Turns } from "../turns/turns.js";

const running = new Map<string, Turns>();

/** Makes the account's turns reachable by outbound sends; the returned function withdraws them. */
export function track(accountId: string, turns: Turns): () => void {
  running.set(accountId, turns);
  return () => {
    if (running.get(accountId) === turns) running.delete(accountId);
  };
}

export const sendText: NonNullable<ChannelOutboundAdapter["sendText"]> = async (ctx) => {
  const turns = running.get(ctx.accountId ?? DEFAULT_ACCOUNT_ID);
  const chatId = chatOfTarget(ctx.to);
  if (!turns) throw new Error("YUI is not running");
  if (!chatId) throw new Error(`YUI target names no chat: ${ctx.to}`);
  return { channel: "yui", messageId: turns.outbound(chatId, ctx.text, ctx.sessionKey) };
};
