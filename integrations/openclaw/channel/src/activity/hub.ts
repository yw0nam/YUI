// What the hooks need of each running account: which chat an OpenClaw session is, its delegation list, and where its frames go.
import type { SessionChat } from "../turns/turns.js";
import type { BackgroundRuns } from "./background-runs.js";
import type { Delegations } from "./delegations.js";
import type { Frame } from "../transport/frames.js";

export type Hub = {
  find(sessionKey: string | undefined): SessionChat | undefined;
  send(chatId: string, frame: Frame): void;
  delegations: Delegations;
  backgroundRuns: BackgroundRuns;
  /** The chats with an open client socket. */
  connectedChats(): string[];
  /** Whether the chat's client turn is open or its run still settling. */
  hasRunningWork(chatId: string): boolean;
  mintTurnId(): string;
  /** Ends a turn the client may be away for; never held. */
  endTurn(chatId: string, turnId: string): void;
};

const hubs = new Map<string, Hub>();

/** Makes the account's chats reachable by the hooks; the returned function withdraws them. */
export function attachActivity(accountId: string, hub: Hub): () => void {
  hubs.set(accountId, hub);
  return () => {
    if (hubs.get(accountId) === hub) hubs.delete(accountId);
  };
}

/** The account and chat whose own session `sessionKey` is. */
export function locate(sessionKey: string | undefined): { hub: Hub; chat: SessionChat } | undefined {
  for (const hub of hubs.values()) {
    const chat = hub.find(sessionKey);
    if (chat) return { hub, chat };
  }
}

/** The connected YUI chat a tool call outside a client turn answers: the exact chat id, else the account's sole connected chat. */
export function resolveBackgroundChat(
  accountId: string | undefined,
  channelId: string | undefined,
  requesterChannel: string | undefined,
): { hub: Hub; chatId: string } | undefined {
  const accountHub = accountId === undefined ? undefined : hubs.get(accountId);
  const candidates = accountId === undefined ? [...hubs.values()] : accountHub ? [accountHub] : [];
  if (channelId !== undefined) {
    for (const hub of candidates) {
      if (hub.connectedChats().includes(channelId)) return { hub, chatId: channelId };
    }
  }
  if (requesterChannel !== "yui" && channelId !== "yui") return undefined;
  const sole = candidates.flatMap((hub) => {
    const connected = hub.connectedChats();
    return connected.length === 1 ? [{ hub, chatId: connected[0] }] : [];
  });
  return sole.length === 1 ? sole[0] : undefined;
}

/** The background run `runKey` of whichever account tracks it; refreshes its idle time. */
export function backgroundRun(runKey: string): { hub: Hub; chatId: string; turnId: string } | undefined {
  for (const hub of hubs.values()) {
    const run = hub.backgroundRuns.get(runKey);
    if (run) return { hub, ...run };
  }
}

/** Ends every background run matching `runIds` or `sessionKeys`, across accounts. */
export function endBackgroundRuns(runIds: string[], sessionKeys: string[]): void {
  for (const hub of hubs.values()) {
    for (const run of hub.backgroundRuns.popByRunOrSession(runIds, sessionKeys)) hub.endTurn(run.chatId, run.turnId);
  }
}

/** Ends the delegation `key` in whichever account lists it. */
export function closeDelegation(key: string, outcome: string | undefined): void {
  for (const hub of hubs.values()) hub.delegations.close(key, outcome);
}
