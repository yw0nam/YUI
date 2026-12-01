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
  switchOn: () => boolean;
  replacing: () => boolean;
  /** Plays a shift's staging; the shown attitude waits for the latest one's promise. */
  onShift?: (shift: Shift) => Promise<void> | void;
  pushTurn: EventBus["push"];
  now?: () => number;
}) {
  const now = deps.now ?? Date.now;
  const current = (): Attitude | "none" => attitudeTowardUser(deps.readUser());
  let on = deps.switchOn();
  let rebasePending = false;
  const detector = createShiftDetector(current());
  let shown: ShownAttitude = on ? detector.staged() : null;
  const shownSubscribers = new Set<(shown: ShownAttitude) => void>();
  /** Counts stagings, so only the latest one that ends settles the shown attitude. */
  let latest = 0;
  let playing = false;

  function publishShown(): void {
    if (playing) return;
    const next = on ? detector.staged() : null;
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

  function stage(shift: Shift): void {
    const ended = deps.onShift?.(shift);
    if (!ended) return;
    const mine = ++latest;
    playing = true;
    void ended.then(() => {
      if (mine !== latest) return;
      playing = false;
      publishShown();
    });
  }

  function forgetStaging(): void {
    latest++;
    playing = false;
  }

  function storeChanged(): void {
    const record = deps.readUser();
    const attitude = attitudeTowardUser(record);
    if (!on || rebasePending) {
      detector.reset(attitude);
      return;
    }
    const cause: ShiftCause = deps.replacing()
      ? "replace"
      : record?.log[0]?.why === SET_BY_USER
        ? "by_hand"
        : "backend";
    const { stage: staged, turn } = detector.store(attitude, cause);
    const shift = staged ?? turn;
    if (shift) noteShift(shift, cause);
    if (staged) stage(staged);
    publishShown();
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
    if (!on || rebasePending) return;
    const shift = detector.preview(attitude);
    if (shift) {
      noteShift(shift, "preview");
      stage(shift);
    }
    publishShown();
  }

  function switchChanged(): void {
    const enabled = deps.switchOn();
    if (enabled === on) return;
    on = enabled;
    if (!on) {
      forgetStaging();
      publishShown();
      return;
    }
    if (rebasePending) return;
    // The switch can reload before the relation in the same cross-window update.
    rebasePending = true;
    queueMicrotask(() => {
      if (!rebasePending) return;
      rebasePending = false;
      if (!on) return;
      detector.reset(current());
      publishShown();
    });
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
      rebasePending = false;
      forgetStaging();
      shownSubscribers.clear();
    },
  };
}
