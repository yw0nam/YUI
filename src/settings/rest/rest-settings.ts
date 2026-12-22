/**
 * Rest settings — the device-wide Rest record (key "yui.dnd"); off is `{}`, never null in storage,
 * since a sibling window's reload rejects a stored null.
 */

import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";
import { type FocusChoice, isRestChoice, type RestChoice } from "./rest-choices";
import { restEndsAt } from "./rest-end";

export interface RestRecord {
  choice?: RestChoice;
  startedAt?: number;
  endsAt?: number;
}

/** A record with a choice that has not ended. */
export type RunningRest = RestRecord & { choice: RestChoice };

/** The break a Focus leaves behind, up to `endsAt`. */
export interface FocusBreak {
  choice: FocusChoice;
  goal?: string;
  focusStartedAt: number;
  endsAt: number;
}

const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function parse(v: unknown): RestRecord | null {
  if (!isPlainObject(v)) return null;
  const r = v as Record<string, unknown>;
  if (r.choice === undefined) return {};
  const { choice, startedAt, endsAt } = r;
  if (!isRestChoice(choice)) return null;
  if ((startedAt !== undefined && !isTime(startedAt)) || (endsAt !== undefined && !isTime(endsAt)))
    return null;
  return {
    choice,
    ...(startedAt === undefined ? {} : { startedAt }),
    ...(endsAt === undefined ? {} : { endsAt }),
  };
}

export function createRestSettings(opts?: { storage?: PersistedStorage<RestRecord> }) {
  const core = createPersistedStore<RestRecord>({
    storage: opts?.storage,
    defaults: {},
    parse,
    equals: (a, b) => a.choice === b.choice && a.startedAt === b.startedAt && a.endsAt === b.endsAt,
  });

  return {
    /** The running Rest at `now`, or null when off or ended; an ended record stays stored. */
    get(now = Date.now()): RunningRest | null {
      const r = core.current();
      if (r.choice === undefined || (r.endsAt !== undefined && r.endsAt <= now)) return null;
      return { ...r } as RunningRest;
    },
    start(choice: RestChoice, opts: { goal?: string; now?: number } = {}): void {
      const now = opts.now ?? Date.now();
      const endsAt = restEndsAt(choice, now);
      core.commit({ choice, startedAt: now, ...(endsAt === undefined ? {} : { endsAt }) });
    },
    end(_now = Date.now()): void {
      core.commit({});
    },
    focusBreak(_now = Date.now()): FocusBreak | null {
      return null;
    },
    clearEnded(_now = Date.now()): void {},
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type RestSettingsStore = ReturnType<typeof createRestSettings>;

export function localStorageRestStorage(key = "yui.dnd"): PersistedStorage<RestRecord> {
  return localStorageStore<RestRecord>(key);
}
