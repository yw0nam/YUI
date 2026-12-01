// What the hooks need of each running account: which chat an OpenClaw session is, its delegation list, and where its frames go.
import type { SessionChat } from "../turns/turns.js";
import type { Delegations } from "./delegations.js";
import type { Frame } from "../transport/frames.js";

export type Hub = {
  find(sessionKey: string | undefined): SessionChat | undefined;
  send(chatId: string, frame: Frame): void;
  delegations: Delegations;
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

/** Ends the delegation `key` in whichever account lists it. */
export function closeDelegation(key: string, outcome: string | undefined): void {
  for (const hub of hubs.values()) hub.delegations.close(key, outcome);
}
