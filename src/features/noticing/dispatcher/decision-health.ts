/** Whether the decision model may be asked now from the stored health, and recording its answers. */

import type { DecisionFailure } from "../../../io/decision/decision-client";
import { type DecisionHealth, mayAsk } from "../../../settings/noticing/decision-health-settings";

export interface NoticingHealth {
  /** Whether the model may be asked now; reads only. */
  canAsk(): boolean;
  /** Records a successful answer. */
  noteOk(): void;
  /** Records a failed answer with its kind. */
  noteFailure(failure: DecisionFailure): void;
  /** Forgets the last answer. */
  reset(): void;
}

export function createNoticingHealth(deps: {
  get(): DecisionHealth;
  set(health: DecisionHealth): void;
  now?: () => number;
}): NoticingHealth {
  const now = deps.now ?? Date.now;

  const reset = (): void => {
    if (deps.get().kind !== "ok") deps.set({ kind: "ok" });
  };

  return {
    canAsk: () => mayAsk(deps.get(), now()),
    noteOk: reset,
    noteFailure(failure) {
      if (failure.kind === "refused") {
        deps.set({ kind: "refused" });
      } else if (failure.kind === "used_up") {
        deps.set({
          kind: "used_up",
          ...(failure.resetsAt === undefined ? {} : { resetsAt: failure.resetsAt }),
        });
      } else {
        deps.set({ kind: "unreachable" });
      }
    },
    reset,
  };
}
