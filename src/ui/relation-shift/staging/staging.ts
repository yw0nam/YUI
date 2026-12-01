/** The staging player: plays one effects-only staging per relation shift in her pet window. */
import type { Shift } from "../../../ambient/relation-shift/shift-detector";

export interface StagingPoint {
  x: number;
  y: number;
}

export function createShiftStaging(_deps: {
  root: HTMLElement;
  stage: HTMLElement;
  behind: HTMLElement;
  front: HTMLElement;
  points: () => { head: StagingPoint | null; chest: StagingPoint | null } | null;
}): { play(shift: Shift): Promise<void>; cancel(): void; dispose(): void } {
  return { play: async () => {}, cancel() {}, dispose() {} };
}
