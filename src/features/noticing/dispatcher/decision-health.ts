/** Whether the decision model may be asked now from the stored health, and recording its answers. */

import type { DecisionFailure } from "../../../io/decision/decision-client";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";

export const HOURLY_RETRY_MS = 3_600_000;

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
  let lastUsedUpAt: number | null = null;

  function reset(): void {
    if (deps.get().kind !== "ok") deps.set({ kind: "ok" });
    lastUsedUpAt = null;
  }

  return {
    canAsk() {
      const health = deps.get();
      if (health.kind === "refused") return false;
      if (health.kind === "used_up") {
        if (health.resetsAt !== undefined) {
          const at = Date.parse(health.resetsAt);
          return Number.isNaN(at) || now() >= at;
        }
        return lastUsedUpAt === null || now() - lastUsedUpAt >= HOURLY_RETRY_MS;
      }
      return true;
    },
    noteOk: reset,
    noteFailure(failure) {
      if (failure.kind === "refused") {
        deps.set({ kind: "refused" });
      } else if (failure.kind === "used_up") {
        lastUsedUpAt = now();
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
