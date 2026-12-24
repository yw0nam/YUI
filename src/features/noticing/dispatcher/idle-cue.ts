/** The due idle cue's question, its bar and the envelope it sends. */

import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { IdleCue } from "./moments";

export const CUE_QUESTION = "Would a word from her be welcome now?";
export const CUE_ID = "welcome";
export const CUE_BAR = 0.75;
export const CUE_QUESTIONS = { [CUE_ID]: CUE_QUESTION };

export function cueEnvelope(cue: IdleCue, ts: number): BusEnvelope {
  return {
    source: "timer_scheduler",
    event_name: `proactive.${cue.id}`,
    ts,
    payload: {
      cue_id: cue.id,
      label: cue.label,
      context: cue.context,
      gap_ms: cue.gap_ms,
    },
  };
}
