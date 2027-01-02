/** How the decision model last answered, under yui.decision-health: the noticing requests and a key check write it. */

import { createPersistedStore, isPlainObject, localStorageStore } from "../persisted-store";

const KINDS = ["ok", "refused", "used_up", "unreachable"] as const;

export interface DecisionHealth {
  kind: (typeof KINDS)[number];
  /** When a used-up daily quota opens again, as an ISO time. */
  resetsAt?: string;
  /** When a used-up quota without a reset time was stamped; it opens on the next local day. */
  usedUpAt?: string;
}

/** The time a used-up quota opens again, or undefined when it has no scheduled reset. */
export function quotaResetAt(health: Readonly<DecisionHealth>): number | undefined {
  if (health.kind !== "used_up") return undefined;
  if (health.resetsAt !== undefined) {
    const at = Date.parse(health.resetsAt);
    return Number.isNaN(at) ? undefined : at;
  }
  if (health.usedUpAt !== undefined) {
    const at = Date.parse(health.usedUpAt);
    if (Number.isNaN(at)) return undefined;
    const day = new Date(at);
    day.setHours(24, 0, 0, 0);
    return day.getTime();
  }
  return undefined;
}

/** Whether the decision model may be asked at `now` from the stored health. */
export function mayAsk(health: Readonly<DecisionHealth>, now: number): boolean {
  if (health.kind === "refused") return false;
  if (health.kind !== "used_up") return true;
  const at = quotaResetAt(health);
  if (at !== undefined) return now >= at;
  // An unreadable time leaves no reset to wait for, so the quota may be asked at once.
  return health.resetsAt !== undefined || health.usedUpAt !== undefined;
}

/** The health as the next request reads it: a used-up quota that may be asked again counts as okay. */
export function effectiveHealth(
  health: Readonly<DecisionHealth>,
  now: number,
): Readonly<DecisionHealth> {
  return health.kind === "used_up" && mayAsk(health, now) ? { kind: "ok" } : health;
}

function parse(v: unknown): DecisionHealth | null {
  if (!isPlainObject(v)) return null;
  const { kind, resetsAt, usedUpAt } = v as {
    kind?: unknown;
    resetsAt?: unknown;
    usedUpAt?: unknown;
  };
  const known = KINDS.find((k) => k === kind);
  if (!known) return null;
  if (
    resetsAt !== undefined &&
    (typeof resetsAt !== "string" || Number.isNaN(Date.parse(resetsAt)))
  ) {
    return null;
  }
  if (
    usedUpAt !== undefined &&
    (typeof usedUpAt !== "string" || Number.isNaN(Date.parse(usedUpAt)))
  ) {
    return null;
  }
  return {
    kind: known,
    ...(resetsAt === undefined ? {} : { resetsAt: resetsAt as string }),
    ...(usedUpAt === undefined ? {} : { usedUpAt: usedUpAt as string }),
  };
}

export function createDecisionHealthSettings(
  opts: { now?: () => number; storage?: ReturnType<typeof localStorageStore<DecisionHealth>> } = {},
) {
  const now = opts.now ?? Date.now;
  const core = createPersistedStore<DecisionHealth>({
    storage: opts.storage ?? localStorageStore("yui.decision-health"),
    defaults: { kind: "ok" },
    parse,
    equals: (a, b) => a.kind === b.kind && a.resetsAt === b.resetsAt && a.usedUpAt === b.usedUpAt,
  });
  const set = (health: DecisionHealth): void => {
    if (health.kind !== "used_up") {
      core.commit({ kind: health.kind });
      return;
    }
    if (health.resetsAt !== undefined) {
      core.commit({ kind: "used_up", resetsAt: health.resetsAt });
      return;
    }
    core.commit({
      kind: "used_up",
      usedUpAt: health.usedUpAt ?? new Date(now()).toISOString(),
    });
  };
  return {
    get: core.get,
    /** The live state without a copy; a render reads it. */
    current: core.current as () => Readonly<DecisionHealth>,
    set,
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type DecisionHealthSettingsStore = ReturnType<typeof createDecisionHealthSettings>;
