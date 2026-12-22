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
import { type FocusChoice, isFocusChoice, isRestChoice, type RestChoice } from "./rest-choices";
import { FOCUS_BREAK_MIN, MIN_MS, restEndsAt } from "./rest-end";

export interface RestRecord {
  choice?: RestChoice;
  startedAt?: number;
  endsAt?: number;
  goal?: string;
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

/** The most characters a stored goal keeps. */
export const GOAL_MAX_CHARS = 120;

const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function parse(v: unknown): RestRecord | null {
  if (!isPlainObject(v)) return null;
  const r = v as Record<string, unknown>;
  if (r.choice === undefined) return {};
  const { choice, startedAt, endsAt, goal } = r;
  if (!isRestChoice(choice)) return null;
  if ((startedAt !== undefined && !isTime(startedAt)) || (endsAt !== undefined && !isTime(endsAt)))
    return null;
  if (goal !== undefined && typeof goal !== "string") return null;
  return {
    choice,
    ...(startedAt === undefined ? {} : { startedAt }),
    ...(endsAt === undefined ? {} : { endsAt }),
    ...(goal === undefined ? {} : { goal }),
  };
}

/** The break after a Focus record, whether it is ahead, running or over. */
function breakAfter({ choice, startedAt, endsAt, goal }: RestRecord): FocusBreak | null {
  if (choice === undefined || !isFocusChoice(choice)) return null;
  if (startedAt === undefined || endsAt === undefined) return null;
  return {
    choice,
    ...(goal === undefined ? {} : { goal }),
    focusStartedAt: startedAt,
    endsAt: endsAt + FOCUS_BREAK_MIN[choice] * MIN_MS,
  };
}

export function createRestSettings(opts?: { storage?: PersistedStorage<RestRecord> }) {
  const core = createPersistedStore<RestRecord>({
    storage: opts?.storage,
    defaults: {},
    parse,
    equals: (a, b) =>
      a.choice === b.choice &&
      a.startedAt === b.startedAt &&
      a.endsAt === b.endsAt &&
      a.goal === b.goal,
  });

  /** The running Rest at `now`, or null when off or ended; an ended record stays stored. */
  const get = (now = Date.now()): RunningRest | null => {
    const r = core.current();
    if (r.choice === undefined || (r.endsAt !== undefined && r.endsAt <= now)) return null;
    return { ...r } as RunningRest;
  };

  return {
    get,
    /** A Focus alone keeps `goal`. */
    start(choice: RestChoice, opts: { goal?: string; now?: number } = {}): void {
      const now = opts.now ?? Date.now();
      const endsAt = restEndsAt(choice, now);
      const goal = isFocusChoice(choice)
        ? Array.from(opts.goal?.trim() ?? "")
            .slice(0, GOAL_MAX_CHARS)
            .join("")
        : "";
      core.commit({
        choice,
        startedAt: now,
        ...(endsAt === undefined ? {} : { endsAt }),
        ...(goal ? { goal } : {}),
      });
    },
    /** Ends what is stored, also when another window wrote it since; a Focus at least a minute old stays stored as ended now, which starts its break. */
    end(now = Date.now()): void {
      core.update(() => {
        const r = get(now);
        const breaks =
          r && isFocusChoice(r.choice) && r.startedAt !== undefined && now - r.startedAt >= MIN_MS;
        return breaks ? { ...r, endsAt: now } : {};
      });
    },
    /** The break running at `now`, or null. */
    focusBreak(now = Date.now()): FocusBreak | null {
      const after = get(now) ? null : breakAfter(core.current());
      return after && now < after.endsAt ? after : null;
    },
    /** Clears a stored Focus whose break is over; a record another window just wrote stays. */
    clearEnded(now = Date.now()): void {
      core.update((r) => {
        const after = breakAfter(r);
        return after && after.endsAt <= now ? {} : r;
      });
    },
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type RestSettingsStore = ReturnType<typeof createRestSettings>;

export function localStorageRestStorage(key = "yui.dnd"): PersistedStorage<RestRecord> {
  return localStorageStore<RestRecord>(key);
}
