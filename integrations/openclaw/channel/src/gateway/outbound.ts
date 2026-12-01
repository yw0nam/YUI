// The accounts that are running, reached by outbound sends to a `yui:<chat_id>` target and by the client tools of a run.
import type { ChannelOutboundAdapter } from "openclaw/plugin-sdk/core";
import { DEFAULT_ACCOUNT_ID } from "../channel/account.js";
import { chatOf } from "../channel/target.js";
import type { Cues } from "../express/cues.js";
import type { ToolCalls } from "../tools/calls.js";
import type { Chats } from "../transport/chats.js";
import type { Turns } from "../turns/turns.js";

export type RunningAccount = { turns: Turns; chats: Chats; calls: ToolCalls; cues: Cues };

const running = new Map<string, RunningAccount>();

/** Makes the account reachable; the returned function withdraws it. */
export function track(accountId: string, account: RunningAccount): () => void {
  running.set(accountId, account);
  return () => {
    if (running.get(accountId) === account) running.delete(accountId);
  };
}

export function runningAccount(accountId: string | null | undefined): RunningAccount | undefined {
  return running.get(accountId ?? DEFAULT_ACCOUNT_ID);
}

export const sendText: NonNullable<ChannelOutboundAdapter["sendText"]> = async (ctx) => {
  const turns = runningAccount(ctx.accountId)?.turns;
  const chatId = chatOf(ctx.to);
  if (!turns) throw new Error("YUI is not running");
  if (!chatId) throw new Error(`YUI target names no chat: ${ctx.to}`);
  return { channel: "yui", messageId: turns.outbound(chatId, ctx.text, ctx.sessionKey) };
};
