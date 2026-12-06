/** Wires this pet window's relation shift to the stores, bridge and event bus. */

import type { RelationPreview } from "../../../contract/types";
import type { EventBus } from "../../../dispatcher/core/event-bus";
import type { Dispatcher } from "../../../dispatcher/dispatcher";
import type { FlagSettingsStore } from "../../../settings/persisted-store";
import type { RelationsStore } from "../../../settings/relations/relations-store";
import { createRelationShift, type ShownAttitude } from "../ambient/relation-shift";
import type { Shift } from "../ambient/shift-detector";

export function wireRelationShift(deps: {
  bus: Pick<EventBus, "push">;
  relationsStore: Pick<RelationsStore, "current" | "subscribe">;
  relationsSwitch: Pick<FlagSettingsStore, "get" | "subscribe">;
  /** True while the ingress RPC replaces the store. */
  replacing: () => boolean;
  onRelationPreview: (cb: (preview: RelationPreview) => void) => () => void;
  now?: () => number;
  register: (dispose: () => void) => void;
}): {
  shown(): ShownAttitude;
  subscribeShown(cb: (shown: ShownAttitude) => void): () => void;
  setWithdrawWaiting(withdraw: Dispatcher["withdrawWaiting"]): void;
  setStaging(staging: { play(shift: Shift): Promise<void> | void }): void;
} {
  // The dispatcher is created after this wiring, so withdrawal is late-bound.
  let withdrawWaiting: Dispatcher["withdrawWaiting"] | null = null;
  // The staging mounts with the stage, so its player is late-bound too.
  let staging: { play(shift: Shift): Promise<void> | void } | null = null;
  const relationShift = createRelationShift({
    readUser: () => deps.relationsStore.current().user,
    switchOn: () => deps.relationsSwitch.get().enabled,
    replacing: deps.replacing,
    onShift: (shift) => staging?.play(shift),
    pushTurn: (turn) => deps.bus.push(turn),
    now: deps.now,
  });
  deps.register(relationShift.dispose);
  deps.register(
    deps.relationsSwitch.subscribe(({ enabled }) => {
      if (!enabled) withdrawWaiting?.((env) => env.event_name === "relation.shift");
      relationShift.switchChanged();
    }),
  );
  deps.register(deps.onRelationPreview(relationShift.preview));
  deps.register(deps.relationsStore.subscribe(relationShift.storeChanged));
  return {
    shown: relationShift.shown,
    subscribeShown: relationShift.subscribeShown,
    setWithdrawWaiting(withdraw) {
      withdrawWaiting = withdraw;
    },
    setStaging(next) {
      staging = next;
    },
  };
}
