// Runs one YUI account until OpenClaw stops it: its socket, its turns, and their place for outbound sends.
import type { ChannelGatewayContextV2 } from "openclaw/plugin-sdk/core";
import { Delegations } from "../activity/delegations.js";
import { attachActivity } from "../activity/hub.js";
import { refusal, type YuiAccount } from "../channel/account.js";
import type { ChannelRuntime } from "../turns/dispatch.js";
import { Replies } from "../replies/replies.js";
import { Chats } from "../transport/chats.js";
import type { Frame } from "../transport/frames.js";
import { serveSockets } from "../transport/server.js";
import { Turns } from "../turns/turns.js";
import { track } from "./outbound.js";

export async function startAccount(ctx: Omit<ChannelGatewayContextV2<YuiAccount>, "scheduler">): Promise<void> {
  const { accountId, account } = ctx;
  const { host, port, key } = account;
  const refuse = (message: string) => {
    ctx.log?.error?.(message);
    ctx.setStatus({ ...ctx.getStatus(), accountId, running: false, lastError: message });
    return new Error(message);
  };
  const refused = refusal(account);
  if (refused) throw refuse(refused);
  const runtime = ctx.channelRuntime as ChannelRuntime | undefined;
  if (!runtime) throw refuse("yui: the host gave no channel runtime");
  const chats = new Chats(ctx.log);
  const send = (chatId: string, frame: Frame) => chats.send(chatId, frame);
  const delegations = new Delegations(send);
  const turns = new Turns({
    runtime,
    cfg: ctx.cfg,
    accountId,
    replies: new Replies(chats),
    onReset: (chatId) => delegations.clear(chatId),
    log: ctx.log,
  });
  const sockets = await serveSockets({
    host,
    port,
    key,
    chats,
    onFrame: (chatId, frame) => turns.handle(chatId, frame),
    log: ctx.log,
  }).catch((error: Error) => {
    throw refuse(`yui: could not listen on ${host}:${port}: ${error.message}`);
  });
  const untrack = track(accountId, turns);
  const detach = attachActivity(accountId, { find: (sessionKey) => turns.ofSession(sessionKey), send, delegations });
  ctx.log?.info?.(`yui: accepting clients on ws://${host}:${port}/ws`);
  ctx.setStatus({ ...ctx.getStatus(), accountId, running: true, lastError: null });
  await new Promise<void>((resolve) => {
    if (ctx.abortSignal.aborted) resolve();
    else ctx.abortSignal.addEventListener("abort", () => resolve(), { once: true });
  });
  untrack();
  detach();
  await sockets.close();
  ctx.setStatus({ ...ctx.getStatus(), accountId, running: false });
}
