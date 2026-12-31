/** Pairs a local gesture's realized reaction with the cue envelope of the same gesture. */

import type { Reacted } from "../../contract";
import type { BusEnvelope } from "../core/event-bus";

export interface GestureReactedPairer {
  /** Records what a tier-1 gesture realized. */
  record(env: BusEnvelope, realized: Reacted): void;
  /** Stamps the recorded reaction on the matching cue envelope, once. */
  attach(env: BusEnvelope): BusEnvelope;
  clear(): void;
}

/** Whether a cue envelope belongs to the local gesture that realized `reacted`. */
function pairsReacted(gesture: string, cue: string): boolean {
  if (gesture === "user.tap_region") return cue.startsWith("proactive.touch_");
  if (gesture === "user.pat_start" || gesture === "user.pat_end")
    return cue === "proactive.head_pat";
  if (gesture === "user.window_sit_drop") return cue === "proactive.window_sit";
  if (gesture === "user.peek_drop") return cue === "proactive.peek";
  if (gesture === "user.drag_start") return cue === "proactive.drag_held";
  return false;
}

export function createGestureReactedPairer(): GestureReactedPairer {
  // The last local gesture's realized reaction, paired with the cue of the same gesture.
  let pending: { gesture: string; ts: number; reacted: Reacted } | null = null;

  return {
    record(env, realized) {
      if (realized.face !== undefined || realized.motion !== undefined) {
        pending = { gesture: env.event_name, ts: env.ts, reacted: realized };
      }
    },
    attach(env) {
      const current = pending;
      if (!current || current.ts !== env.ts) return env;
      if (!pairsReacted(current.gesture, env.event_name)) return env;
      pending = null;
      return { ...env, payload: { ...env.payload, reacted: { ...current.reacted } } };
    },
    clear() {
      pending = null;
    },
  };
}
