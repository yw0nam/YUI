/** The relation shift detector: a shift of the attitude toward the user from stored attitudes, drag previews and resets. */
import { ATTITUDES, type Attitude, type RelationPreview } from "../../../contract/types";

export type ShiftCause = "backend" | "by_hand" | "replace";

export interface Shift {
  from: Attitude;
  to: Attitude;
  /** The attitudes crossed, one or more. */
  steps: number;
}

export interface ShiftDetector {
  store(
    attitude: Attitude | "none",
    cause: ShiftCause,
  ): { stage: Shift | null; turn: Shift | null };
  preview(crossing: RelationPreview): Shift | null;
  staged(): Attitude | "none";
  reset(attitude: Attitude | "none"): void;
}

/** Null between an unrated relation and a rated one, and between equal attitudes. */
function shiftFrom(from: Attitude | "none", to: Attitude | "none"): Shift | null {
  if (from === "none" || to === "none" || from === to) return null;
  return { from, to, steps: Math.abs(ATTITUDES.indexOf(to) - ATTITUDES.indexOf(from)) };
}

export function createShiftDetector(baseline: Attitude | "none"): ShiftDetector {
  /** The last attitude the store held. */
  let stored = baseline;
  /** The target attitude of the latest staging or silent update. */
  let staged = baseline;
  return {
    store(attitude, cause) {
      const stage = cause === "by_hand" ? null : shiftFrom(stored, attitude);
      stored = attitude;
      if (cause !== "by_hand") staged = attitude;
      return { stage, turn: cause === "backend" ? stage : null };
    },
    preview({ from, to }) {
      const stage = shiftFrom(from, to);
      staged = to;
      return stage;
    },
    staged: () => staged,
    reset(attitude) {
      stored = attitude;
      staged = attitude;
    },
  };
}
