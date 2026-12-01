/** Wires this pet window's relation shift to the stores, bridge and event bus. */
import {
  createRelationShift,
  type ShownAttitude,
} from "../../ambient/relation-shift/relation-shift";
import type { Shift } from "../../ambient/relation-shift/shift-detector";
import type { Attitude } from "../../contract/types";
import type { EventBus } from "../../dispatcher/core/event-bus";
import type { FlagSettingsStore } from "../../settings/persisted-store";
import type { RelationsStore } from "../../settings/relations/relations-store";

export function wireRelationShift(deps: {
  bus: Pick<EventBus, "push">;
  relationsStore: Pick<RelationsStore, "current" | "reloadFromStorage" | "subscribe">;
  relationsSwitch: Pick<FlagSettingsStore, "get" | "subscribe">;
  /** True while the ingress RPC replaces the store. */
  replacing: () => boolean;
  /** The settings window's drag previews: the attitude under the slider, or null at rest. */
  onRelationPreview: (cb: (attitude: Attitude | null) => void) => () => void;
  /** Receives each shift to stage; absent, the shift is only logged. */
  onShift?: (shift: Shift) => void;
  now?: () => number;
  register: (dispose: () => void) => void;
}): { shown(): ShownAttitude; subscribeShown(cb: (shown: ShownAttitude) => void): () => void } {
  const relationShift = createRelationShift({
    readUser: () => deps.relationsStore.current().user,
    reloadUser: () => deps.relationsStore.reloadFromStorage(),
    switchOn: () => deps.relationsSwitch.get().enabled,
    replacing: deps.replacing,
    onShift: deps.onShift,
    pushTurn: (turn) => deps.bus.push(turn),
    now: deps.now,
  });
  deps.register(relationShift.dispose);
  deps.register(deps.relationsSwitch.subscribe(relationShift.switchChanged));
  deps.register(deps.onRelationPreview(relationShift.preview));
  deps.register(deps.relationsStore.subscribe(relationShift.storeChanged));
  return { shown: relationShift.shown, subscribeShown: relationShift.subscribeShown };
}
