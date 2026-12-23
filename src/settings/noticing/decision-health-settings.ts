/** How the decision model last answered, under yui.decision-health. */

import { createPersistedStore } from "../persisted-store";

export interface DecisionHealth {
  kind: "ok" | "refused" | "used_up" | "unreachable";
  /** When a used-up daily quota opens again, as an ISO time. */
  resetsAt?: string;
}

export function createDecisionHealthSettings() {
  const core = createPersistedStore<DecisionHealth>({
    defaults: { kind: "unreachable" },
    parse: () => null,
    equals: () => true,
  });
  return {
    get: core.get,
    set: core.commit,
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type DecisionHealthSettingsStore = ReturnType<typeof createDecisionHealthSettings>;
