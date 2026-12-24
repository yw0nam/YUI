/** A break reason held until a lull, checked once more as it goes out. */

import type { Lull } from "../../../dispatcher/core/lull";
import {
  type SpeakingReason,
  sameReason,
} from "../../../settings/noticing/speaking-reasons-settings";
import { keepIncluded } from "./exclude";
import type { MomentKind, WindowNow } from "./moments";

export const BREAK_DROP_MS = 30 * 60_000;

export type HeldDropWhy = "after 30 minutes" | "row gone" | "excluded" | "replaced" | "deleted";

export interface HeldReason {
  reason: SpeakingReason;
  moment: MomentKind;
  window: WindowNow;
  earlier?: { app: string; title: string; day: string };
  pickedAt: number;
  threadIds?: readonly string[];
}

export interface HeldReasonDeps {
  now(): number;
  lull: Pick<Lull, "isInLull">;
  isExcluded: (app: string | null | undefined) => boolean;
  row(id: string): SpeakingReason | undefined;
  canStart(): boolean;
  push(entry: HeldReason): void;
  drop(entry: HeldReason, why: HeldDropWhy): void;
}

export function createHeldReason(deps: HeldReasonDeps) {
  let held: HeldReason | null = null;

  const dropCurrent = (why: HeldDropWhy): void => {
    if (!held) return;
    const entry = held;
    held = null;
    deps.drop(entry, why);
  };

  /** Drops a held reason whose window or earlier window is excluded, or whose row is off or edited. */
  function prune(): void {
    if (!held) return;
    const row = deps.row(held.reason.id);
    if (!row?.enabled || !sameReason(row, held.reason)) {
      dropCurrent("row gone");
      return;
    }
    const windows = [held.window, ...(held.earlier ? [held.earlier] : [])];
    if (keepIncluded(windows, (w) => w.app, deps.isExcluded).length !== windows.length) {
      dropCurrent("excluded");
    }
  }

  return {
    get: (): HeldReason | null => held,
    /** Holds a break reason; replaces and returns the prior one when present. */
    hold(entry: HeldReason): HeldReason | null {
      const prior = held;
      held = entry;
      return prior;
    },
    same(reasonId: string): boolean {
      return held?.reason.id === reasonId;
    },
    prune,
    /** Drops a held reason once it has waited 30 minutes. */
    expire(): void {
      if (held && deps.now() - held.pickedAt >= BREAK_DROP_MS) dropCurrent("after 30 minutes");
    },
    drop(why: HeldDropWhy): void {
      dropCurrent(why);
    },
    /** Drops the held reason without a log line. */
    clear(): void {
      held = null;
    },
    /** At a lull, checks the row and exclusions once more and pushes when a turn may start. */
    release(): "pushed" | "wait" | "cleared" {
      if (!held) return "cleared";
      prune();
      if (!held) return "cleared";
      if (!deps.lull.isInLull()) return "wait";
      if (!deps.canStart()) return "wait";
      const entry = held;
      held = null;
      deps.push(entry);
      return "pushed";
    },
  };
}
