/** Wires this pet window's relation shift detector: its relation store and the settings window's drag previews in, a staging sink and one relation.shift candidate out. */
import {
  createShiftDetector,
  type Shift,
  type ShiftCause,
} from "../../ambient/relation-shift/shift-detector";
import { ATTITUDES, type Attitude } from "../../contract/types";
import type { EventBus } from "../../dispatcher/core/event-bus";
import { createLogger } from "../../logger";
import type { FlagSettingsStore } from "../../settings/persisted-store";
import {
  attitudeOf,
  type Relations,
  type RelationsStore,
  SET_BY_USER,
} from "../../settings/relations/relations-store";

const log = createLogger("wire-relation-shift");

/** The attitude her window shows toward the user: the attitude, "none" while not rated, null while the Relations switch is off. */
export type ShownAttitude = Attitude | "none" | null;

export function wireRelationShift(deps: {
  bus: Pick<EventBus, "push">;
  relationsStore: Pick<RelationsStore, "current" | "subscribe">;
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
  const now = deps.now ?? Date.now;
  const attitudeTowardUser = (relations: Readonly<Relations>): Attitude | "none" => {
    const value = relations.user?.value;
    return value === undefined ? "none" : attitudeOf(value);
  };
  const current = (): Attitude | "none" => attitudeTowardUser(deps.relationsStore.current());
  let on = deps.relationsSwitch.get().enabled;
  const baseline = current();
  const detector = createShiftDetector(baseline);
  let shown: ShownAttitude = on ? baseline : null;
  const shownSubscribers = new Set<(shown: ShownAttitude) => void>();

  function setShown(next: ShownAttitude): void {
    if (next === shown) return;
    shown = next;
    for (const cb of shownSubscribers) cb(next);
  }

  function noteShift(shift: Shift, cause: ShiftCause | "preview"): void {
    log.info("relation_shift", {
      from: shift.from,
      to: shift.to,
      cause,
      steps: shift.steps,
    });
  }

  function onStored(relations: Readonly<Relations>): void {
    if (!on) return;
    const record = relations.user;
    const attitude = attitudeTowardUser(relations);
    const cause: ShiftCause = deps.replacing()
      ? "replace"
      : record?.log[0]?.why === SET_BY_USER
        ? "by_hand"
        : "backend";
    const { stage, turn } = detector.store(attitude, cause);
    const shift = stage ?? turn;
    if (shift) noteShift(shift, cause);
    if (stage) deps.onShift?.(stage);
    setShown(attitude);
    if (!turn) return;
    const rose = ATTITUDES.indexOf(turn.to) > ATTITUDES.indexOf(turn.from);
    deps.bus.push({
      source: "relation_source",
      event_name: "relation.shift",
      ts: now(),
      payload: { from: turn.from, to: turn.to, direction: rose ? "rose" : "fell" },
    });
  }

  function onPreview(attitude: Attitude | null): void {
    if (!on) return;
    const shift = detector.preview(attitude);
    if (shift) {
      noteShift(shift, "preview");
      deps.onShift?.(shift);
    }
    setShown(attitude ?? current());
  }

  const offStore = deps.relationsStore.subscribe(onStored);
  const offPreview = deps.onRelationPreview(onPreview);
  // The switch re-baselines silently: a window that turned relations off and on stages nothing for it.
  const offSwitch = deps.relationsSwitch.subscribe((state) => {
    if (state.enabled === on) return;
    on = state.enabled;
    if (!on) {
      setShown(null);
      return;
    }
    detector.reset(current());
    setShown(current());
  });
  deps.register(() => {
    offStore();
    offPreview();
    offSwitch();
  });

  return {
    shown: () => shown,
    subscribeShown(cb) {
      shownSubscribers.add(cb);
      return () => shownSubscribers.delete(cb);
    },
  };
}
