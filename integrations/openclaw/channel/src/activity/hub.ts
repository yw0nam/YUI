// What the hooks need of the running account: which chat an OpenClaw session is, and where its frames go.
import type { Frame } from "../transport/frames.js";
import { Delegations } from "./delegations.js";

export type Hub = {
  /** The chat whose own session `sessionKey` is, with the turn running in it. */
  find(sessionKey: string | undefined): { chatId: string; turnId?: string } | undefined;
  send(chatId: string, frame: Frame): void;
};

let current: { hub: Hub; delegations: Delegations } | undefined;

export function activeHub(): typeof current {
  return current;
}

/** Makes the account's chats reachable by the hooks; the returned function withdraws them. */
export function attachActivity(hub: Hub): () => void {
  const attached = { hub, delegations: new Delegations(hub.send) };
  current = attached;
  return () => {
    if (current === attached) current = undefined;
  };
}

export function clearDelegations(chatId: string): void {
  current?.delegations.clear(chatId);
}
