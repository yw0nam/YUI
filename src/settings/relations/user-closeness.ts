/** The user's closeness to this window's character, read from its relations store and the Relations switch. */
import type { Attitude, Closeness } from "../../contract/types";
import type { FlagSettingsStore } from "../persisted-store";
import { attitudeOf, closenessOf, type RelationsStore } from "./relations-store";

type ClosenessSources = {
  relations: Pick<RelationsStore, "current">;
  relationsSwitch: Pick<FlagSettingsStore, "get">;
};

type Stores = {
  relations: Pick<RelationsStore, "current" | "subscribe">;
  relationsSwitch: Pick<FlagSettingsStore, "get" | "subscribe">;
};

/** Neutral while the Relations switch is off. */
export function userAttitude({ relations, relationsSwitch }: ClosenessSources): Attitude {
  if (!relationsSwitch.get().enabled) return "neutral";
  return attitudeOf(relations.current().user?.value ?? 0);
}

/** Neutral while the Relations switch is off. */
export function userCloseness(stores: Stores): Closeness {
  return closenessOf(userAttitude(stores));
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
