/** Routes relation changes toward the user to staging, turns, and the shown attitude. */
import { ATTITUDES, type Attitude } from "../../contract/types";
import type { EventBus } from "../../dispatcher/core/event-bus";
import { createLogger } from "../../logger";
import {
  attitudeOf,
  type RelationRecord,
  SET_BY_USER,
} from "../../settings/relations/relations-store";
import { createShiftDetector, type Shift, type ShiftCause } from "./shift-detector";

const log = createLogger("relation-shift");

export type ShownAttitude = Attitude | "none" | null;

function attitudeTowardUser(record: RelationRecord | undefined): Attitude | "none" {
  return record ? attitudeOf(record.value) : "none";
}

export function createRelationShift(deps: {
  readUser: () => RelationRecord | undefined;
  reloadUser: () => void;
  switchOn: () => boolean;
  replacing: () => boolean;
  onShift?: (shift: Shift) => void;
  pushTurn: EventBus["push"];
  now?: () => number;
}) {
  const now = deps.now ?? Date.now;
  const current = (): Attitude | "none" => attitudeTowardUser(deps.readUser());
  let on = deps.switchOn();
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

  function storeChanged(): void {
    const record = deps.readUser();
    const attitude = attitudeTowardUser(record);
    if (!on) {
      detector.reset(attitude);
      return;
    }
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
    deps.pushTurn({
      source: "relation_source",
      event_name: "relation.shift",
      ts: now(),
      payload: { from: turn.from, to: turn.to, direction: rose ? "rose" : "fell" },
    });
  }

  function preview(attitude: Attitude | null): void {
    if (!on) return;
    const shift = detector.preview(attitude);
    if (shift) {
      noteShift(shift, "preview");
      deps.onShift?.(shift);
    }
    setShown(attitude ?? current());
  }

  function switchChanged(): void {
    const enabled = deps.switchOn();
    if (enabled === on) return;
    if (!enabled) {
      on = false;
      setShown(null);
      return;
    }
    // The switch can reload before the relation in the same cross-window update.
    deps.reloadUser();
    const attitude = current();
    on = true;
    detector.reset(attitude);
    setShown(attitude);
  }

  return {
    storeChanged,
    switchChanged,
    preview,
    shown: () => shown,
    subscribeShown(cb: (shown: ShownAttitude) => void) {
      shownSubscribers.add(cb);
      return () => shownSubscribers.delete(cb);
    },
    dispose() {
      shownSubscribers.clear();
    },
  };
}
