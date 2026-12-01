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
  /** The last attitude the store held. */
  let stored = baseline;
  /** The baseline for the next preview crossing. */
  let staged = baseline;
  let dragOpen = false;

  function closeDrag(): void {
    dragOpen = false;
    staged = stored;
  }

  return {
    store(attitude, cause) {
      if (attitude === stored) return { stage: null, turn: null };
      if (cause === "by_hand") {
        stored = attitude;
        if (!dragOpen) staged = stored;
        return { stage: null, turn: null };
      }
      if (dragOpen) closeDrag();
      const stage = shiftFrom(staged, attitude);
      const turn = cause === "backend" ? stage : null;
      stored = attitude;
      staged = attitude;
      return { stage, turn };
    },
    preview(attitude) {
      if (attitude === null) {
        closeDrag();
        return null;
      }
      dragOpen = true;
      const shift = shiftFrom(staged, attitude);
      staged = attitude;
      return shift;
    },
    staged: () => staged,
    reset(attitude) {
      stored = attitude;
      closeDrag();
    },
  };
}
