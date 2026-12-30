// Runs one YUI account until OpenClaw stops it: its socket, its turns and tool calls, and their place for outbound sends and client tools.
import { CHANNEL_APPROVAL_NATIVE_RUNTIME_CONTEXT_CAPABILITY } from "openclaw/plugin-sdk/approval-handler-runtime";
import { registerChannelRuntimeContext } from "openclaw/plugin-sdk/channel-runtime-context";
import type { ChannelGatewayContextV2 } from "openclaw/plugin-sdk/core";
import { Asks } from "../asks/asks.js";
import { BACKGROUND_RUN_TTL_MS, BackgroundRuns } from "../activity/background-runs.js";
import { Delegations } from "../activity/delegations.js";
import { attachActivity } from "../activity/hub.js";
import { refusal, type YuiAccount } from "../channel/account.js";
import { Cues } from "../express/cues.js";
import type { ChannelRuntime } from "../turns/dispatch.js";
import { Replies } from "../replies/replies.js";
import { ToolCalls } from "../tools/calls.js";
import { QuestionClient } from "../asks/questions.js";
import { presentQuestion } from "./outbound.js";
import { Chats } from "../transport/chats.js";
import type { Frame } from "../transport/frames.js";
import { serveSockets } from "../transport/server.js";
import { Turns } from "../turns/turns.js";
import { track } from "./running.js";

// Idle background runs are swept every 30 s.
const SWEEP_EVERY_MS = 30_000;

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
  const questions = new QuestionClient(ctx.cfg);
  const connected = new Set<string>();
  const chats: Chats = new Chats(
    ctx.log,
    (chatId) => {
      connected.delete(chatId);
      backgroundRuns.popChat(chatId);
      calls.gone(chatId);
    },
    (chatId) => {
      connected.add(chatId);
      delegations.announce(chatId);
      asks.replay(chatId);
    },
  );
  const asks = new Asks(chats, ctx.log);
  const calls = new ToolCalls(chats);
  const cues = new Cues();
  const backgroundRuns = new BackgroundRuns();
  // Activity is live progress: held for an away client, it would push out the reply the client missed.
  const send = (chatId: string, frame: Frame) => chats.trySend(chatId, frame);
  // Every ready sends the whole list, so a change while the client is away is not held.
  const delegations: Delegations = new Delegations((chatId, frame) => chats.trySend(chatId, frame));
  const replies = new Replies(chats);
  const turns = new Turns({
    runtime,
    cfg: ctx.cfg,
    accountId,
    replies,
    cues,
    present: (chatId, payload) => presentQuestion(accountId, chatId, payload),
    onReset: (chatId) => {
      delegations.clear(chatId);
      for (const run of backgroundRuns.popChat(chatId)) replies.endLive(chatId, run.turnId);
      asks.reset(chatId);
    },
    takeBackgroundTurn: (_chatId, sessionKey) => (sessionKey ? backgroundRuns.popForSession(sessionKey) : undefined),
    log: ctx.log,
  });
  const sockets = await serveSockets({
    host,
    port,
    key,
    chats,
    onFrame: (chatId, frame) => {
      calls.handle(chatId, frame);
      turns.handle(chatId, frame);
      asks.handle(chatId, frame);
    },
    log: ctx.log,
  }).catch((error: Error) => {
    throw refuse(`yui: could not listen on ${host}:${port}: ${error.message}`);
  });
  const approvals = registerChannelRuntimeContext({
    channelRuntime: ctx.channelRuntime,
    channelId: "yui",
    accountId,
    capability: CHANNEL_APPROVAL_NATIVE_RUNTIME_CONTEXT_CAPABILITY,
    context: { asks, log: ctx.log },
    abortSignal: ctx.abortSignal,
  });
  const untrack = track(accountId, {
    turns,
    asks,
    questions,
    log: ctx.log,
    tools: {
      declared: (chatId) => chats.declared(chatId),
      runningTurn: (chatId) => turns.runningTurn(chatId) ?? backgroundRuns.activeTurnForChat(chatId),
      chatOfSession: (sessionKey) => turns.ofSession(sessionKey)?.chatId,
      call: (...call) => calls.call(...call),
      record: (chatId, placements) => cues.record(chatId, placements),
    },
  });
  const detach = attachActivity(accountId, {
    find: (sessionKey) => turns.ofSession(sessionKey),
    send,
    delegations,
    backgroundRuns,
    connectedChats: () => [...connected],
    hasRunningWork: (chatId) => turns.hasRunningWork(chatId),
    mintTurnId: () => replies.mintTurnId(),
    endTurn: (chatId, turnId) => {
      replies.endLive(chatId, turnId);
    },
  });
  // Closing an idle background run must not hold the process open.
  const sweep = setInterval(() => {
    for (const run of backgroundRuns.popExpired(Date.now(), BACKGROUND_RUN_TTL_MS)) replies.endLive(run.chatId, run.turnId);
  }, SWEEP_EVERY_MS);
  sweep.unref?.();
  const stopSweep = () => clearInterval(sweep);
  ctx.abortSignal.addEventListener("abort", stopSweep, { once: true });
  ctx.log?.info?.(`yui: accepting clients on ws://${host}:${port}/ws`);
  ctx.setStatus({ ...ctx.getStatus(), accountId, running: true, lastError: null });
  await new Promise<void>((resolve) => {
    if (ctx.abortSignal.aborted) resolve();
    else ctx.abortSignal.addEventListener("abort", () => resolve(), { once: true });
  });
  stopSweep();
  ctx.abortSignal.removeEventListener("abort", stopSweep);
  untrack();
  detach();
  backgroundRuns.clear();
  approvals?.dispose();
  try {
    await sockets.close();
  } finally {
    await questions.close();
  }
  ctx.setStatus({ ...ctx.getStatus(), accountId, running: false });
}
