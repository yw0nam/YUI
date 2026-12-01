/** The user's closeness to this window's character, read from its relations store and the Relations switch. */
import type { Closeness } from "../../contract/types";
import type { FlagSettingsStore } from "../persisted-store";
import { attitudeOf, closenessOf, type RelationsStore } from "./relations-store";

type Stores = {
  relations: Pick<RelationsStore, "current" | "subscribe">;
  relationsSwitch: Pick<FlagSettingsStore, "get" | "subscribe">;
};

/** Neutral while the Relations switch is off. */
export function userCloseness({ relations, relationsSwitch }: Stores): Closeness {
  if (!relationsSwitch.get().enabled) return "neutral";
  return closenessOf(attitudeOf(relations.current().user?.value ?? 0));
}

/** Calls `cb` on a relations or switch change; returns the unsubscriber. */
export function subscribeUserCloseness(stores: Stores, cb: () => void): () => void {
  const offRelations = stores.relations.subscribe(cb);
  const offSwitch = stores.relationsSwitch.subscribe(cb);
  return () => {
    offRelations();
    offSwitch();
  };
}
