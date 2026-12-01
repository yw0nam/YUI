// Runs one YUI account until OpenClaw stops it: its socket, its turns, and their place for outbound sends.
import type { ChannelGatewayContextV2 } from "openclaw/plugin-sdk/core";
import type { YuiAccount } from "../channel/account.js";
import type { ChannelRuntime } from "../turns/dispatch.js";
import { Replies } from "../replies/replies.js";
import { Chats } from "../transport/chats.js";
import { serveSockets } from "../transport/server.js";
import { Turns } from "../turns/turns.js";
import { track } from "./outbound.js";

/** A host only this machine can reach, where a missing key exposes nothing. */
function isLoopback(host: string): boolean {
  return host === "localhost" || host === "::1" || /^127(\.\d{1,3}){3}$/.test(host);
}

export async function startAccount(ctx: Omit<ChannelGatewayContextV2<YuiAccount>, "scheduler">): Promise<void> {
  const { accountId, account } = ctx;
  const { host, port, key } = account;
  const refuse = (message: string) => {
    ctx.log?.error?.(message);
    ctx.setStatus({ ...ctx.getStatus(), accountId, running: false, lastError: message });
    return new Error(message);
  };
  if (!key && !isLoopback(host)) throw refuse(`yui: refusing to serve ${host} without channels.yui.key`);
  const runtime = ctx.channelRuntime as ChannelRuntime | undefined;
  if (!runtime) throw refuse("yui: the host gave no channel runtime");
  const chats = new Chats();
  const turns = new Turns({ runtime, cfg: ctx.cfg, accountId, replies: new Replies(chats), log: ctx.log });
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
  ctx.log?.info?.(`yui: accepting clients on ws://${host}:${port}/ws`);
  ctx.setStatus({ ...ctx.getStatus(), accountId, running: true, lastError: null });
  await new Promise<void>((resolve) => {
    if (ctx.abortSignal.aborted) resolve();
    else ctx.abortSignal.addEventListener("abort", () => resolve(), { once: true });
  });
  untrack();
  await sockets.close();
  ctx.setStatus({ ...ctx.getStatus(), accountId, running: false });
}
