/** How the decision model last answered, under yui.decision-health: the noticing requests and a key check write it. */

import { createPersistedStore, isPlainObject, localStorageStore } from "../persisted-store";

const KINDS = ["ok", "refused", "used_up", "unreachable"] as const;

export interface DecisionHealth {
  kind: (typeof KINDS)[number];
  /** When a used-up daily quota opens again, as an ISO time. */
  resetsAt?: string;
}

function parse(v: unknown): DecisionHealth | null {
  if (!isPlainObject(v)) return null;
  const { kind, resetsAt } = v as { kind?: unknown; resetsAt?: unknown };
  const known = KINDS.find((k) => k === kind);
  if (!known) return null;
  if (resetsAt === undefined) return { kind: known };
  if (typeof resetsAt !== "string" || Number.isNaN(Date.parse(resetsAt))) return null;
  return { kind: known, resetsAt };
}

export function createDecisionHealthSettings() {
  const core = createPersistedStore<DecisionHealth>({
    storage: localStorageStore("yui.decision-health"),
    defaults: { kind: "ok" },
    parse,
    equals: (a, b) => a.kind === b.kind && a.resetsAt === b.resetsAt,
  });
  return {
    get: core.get,
    /** The live state without a copy; a render reads it. */
    current: core.current as () => Readonly<DecisionHealth>,
    set: core.commit,
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type DecisionHealthSettingsStore = ReturnType<typeof createDecisionHealthSettings>;
