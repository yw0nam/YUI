/** Asking the decision model whether a due idle cue should go out now. */

import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type {
  DecisionAnswer,
  DecisionDecideInput,
  DecisionFailure,
} from "../../../io/decision/decision-client";
import type { Logger } from "../../../logger";
import type { NoticingHealth } from "./decision-health";
import type { IdleCue } from "./moments";

const CUE_QUESTION = "Would a word from her be welcome now?";
const CUE_ID = "welcome";
const CUE_BAR = 0.75;

export interface IdleCueAsking {
  cue: IdleCue;
  state: Record<string, unknown>;
  decide: (
    input: DecisionDecideInput,
    signal?: AbortSignal,
  ) => Promise<DecisionAnswer | DecisionFailure>;
  signal: AbortSignal;
  health: Pick<NoticingHealth, "noteOk" | "noteFailure">;
  now: () => number;
  log: Logger;
  /** Noticing is still active, her agent is connected and the front app is not excluded. */
  canSend: () => boolean;
  push: (env: BusEnvelope) => boolean;
}

/** Asks the cue question, records the health and decision lines, and pushes the cue when sent. */
export async function askIdleCue(deps: IdleCueAsking): Promise<"sent" | "none" | "aborted"> {
  const started = deps.now();
  let result: DecisionAnswer | DecisionFailure;
  try {
    result = await deps.decide(
      { state: deps.state, questions: { [CUE_ID]: CUE_QUESTION } },
      deps.signal,
    );
  } catch (err) {
    if (deps.signal.aborted) return "aborted";
    deps.log.warn("decision_failed", { moment: "quiet", error: String(err) });
    return "none";
  }
  if (deps.signal.aborted) return "aborted";
  const ms = deps.now() - started;
  if (!deps.canSend()) return "none";
  if ("kind" in result) {
    deps.health.noteFailure(result);
    deps.log.warn("decision", {
      moment: "quiet",
      kind: result.kind,
      probability: 0,
      tokens: 0,
      ms,
      asked: 1,
    });
    return "none";
  }
  deps.health.noteOk();
  const probability = result.probabilities[CUE_ID] ?? 0;
  const send = probability >= CUE_BAR && deps.canSend();
  deps.log.warn("decision", {
    moment: "quiet",
    reason: send ? "welcome" : "none",
    probability,
    tokens: result.inputTokens,
    ms,
    asked: 1,
  });
  if (!send) return "none";
  deps.push({
    source: "timer_scheduler",
    event_name: `proactive.${deps.cue.id}`,
    ts: deps.now(),
    payload: {
      cue_id: deps.cue.id,
      label: deps.cue.label,
      context: deps.cue.context,
      gap_ms: deps.cue.gap_ms,
    },
  });
  return "sent";
}
