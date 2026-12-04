/** The XR viewer's pending cue rules, kept pure for the attend fix. */
import type { RenderMotionSignal } from "../../renderer";
import type { StrollPhase } from "./stroll";

export interface CueState {
  pending: RenderMotionSignal | null;
  active: RenderMotionSignal | null;
  approach: boolean;
}

export const IDLE_CUES: CueState = { pending: null, active: null, approach: false };

export type CueEvent =
  | { kind: "cue"; signal: RenderMotionSignal }
  | { kind: "reset" }
  | { kind: "release" };

export function feedCue(
  state: CueState,
  _event: CueEvent,
  _phase: StrollPhase["kind"] | null,
): { state: CueState; play?: RenderMotionSignal | null; releaseKept?: true } {
  return { state };
}

export function afterStrollStep(
  state: CueState,
  _step: { from: StrollPhase["kind"]; to: StrollPhase["kind"]; consumed: boolean },
): { state: CueState; entered: boolean; play?: RenderMotionSignal } {
  return { state, entered: false };
}

export function isHeld(_state: CueState, _currentMotionId: string | null): boolean {
  return false;
}
