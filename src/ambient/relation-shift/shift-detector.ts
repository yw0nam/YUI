/** The relation shift detector: a shift of the attitude toward the user from stored attitudes, drag previews and resets. */
import type { Attitude } from "../../contract/types";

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
  reset(attitude: Attitude | "none"): void;
}

export function createShiftDetector(_baseline: Attitude | "none"): ShiftDetector {
  return {
    store: () => ({ stage: null, turn: null }),
    preview: () => null,
    reset: () => {},
  };
}
