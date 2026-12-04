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
  event: CueEvent,
  phase: StrollPhase["kind"] | null,
): { state: CueState; play?: RenderMotionSignal | null; releaseKept?: true } {
  switch (event.kind) {
    case "cue":
      return { state: { ...state, pending: event.signal, approach: true } };
    case "reset": {
      const next = { ...state, active: null };
      return phase === "walk" || phase === "sit" ? { state: next } : { state: next, play: null };
    }
    case "release": {
      if (state.pending) {
        return { state: { ...state, pending: { ...state.pending, keep: false } } };
      }
      return { state, releaseKept: true };
    }
  }
}

export function afterStrollStep(
  state: CueState,
  step: { from: StrollPhase["kind"]; to: StrollPhase["kind"]; consumed: boolean },
): { state: CueState; entered: boolean; play?: RenderMotionSignal } {
  const approached = step.consumed && state.approach;
  const entered = step.to !== step.from || (approached && step.to === "attend");
  const next = approached ? { ...state, approach: false } : state;
  if (entered && step.to === "attend" && next.pending) {
    const play = next.pending;
    return { state: { ...next, pending: null, active: play }, entered, play };
  }
  return { state: next, entered };
}

export function isHeld(state: CueState, currentMotionId: string | null): boolean {
  return state.active !== null && currentMotionId === state.active.id;
}
