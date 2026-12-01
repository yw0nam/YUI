/** The relation shift detector: a shift of the attitude toward the user from stored attitudes, drag previews and resets. */
import { ATTITUDES, type Attitude } from "../../contract/types";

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
  preview(attitude: Attitude | null): Shift | null;
  staged(): Attitude | "none";
  reset(attitude: Attitude | "none"): void;
}

/** Null between an unrated relation and a rated one, and between equal attitudes. */
function shiftFrom(from: Attitude | "none", to: Attitude | "none"): Shift | null {
  if (from === "none" || to === "none" || from === to) return null;
  return { from, to, steps: Math.abs(ATTITUDES.indexOf(to) - ATTITUDES.indexOf(from)) };
}

export function createShiftDetector(baseline: Attitude | "none"): ShiftDetector {
  /** The last attitude the store held: a backend change turns from it, so a preview never hides that turn. */
  let stored = baseline;
  /** The last attitude a staging ended on or started toward: a staging starts from it. */
  let staged = baseline;
  return {
    store(attitude, cause) {
      // A write that leaves the stored attitude does nothing: a drag preview that never committed stays the staged attitude.
      if (attitude === stored) return { stage: null, turn: null };
      const turn = cause === "backend" ? shiftFrom(stored, attitude) : null;
      const stage = stored === "none" ? null : shiftFrom(staged, attitude);
      stored = attitude;
      staged = attitude;
      return { stage, turn };
    },
    preview(attitude) {
      if (attitude === null) {
        staged = stored;
        return null;
      }
      const shift = shiftFrom(staged, attitude);
      // A preview from an unrated relation stages nothing but still sets the baseline the next preview starts from.
      staged = attitude;
      return shift;
    },
    staged: () => staged,
    reset(attitude) {
      stored = attitude;
      staged = attitude;
    },
  };
}
