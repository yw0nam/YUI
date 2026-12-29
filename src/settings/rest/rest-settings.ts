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
  /** The user turned her voice off for this Focus. */
  voiceOff?: true;
}

/** A record with a choice that has not ended. */
export type RunningRest = RestRecord & { choice: RestChoice };

/** The break a Focus leaves behind, up to `endsAt`. */
export interface FocusBreak {
  choice: FocusChoice;
  focusStartedAt: number;
  endsAt: number;
}

const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function parse(v: unknown): RestRecord | null {
  if (!isPlainObject(v)) return null;
  const r = v as Record<string, unknown>;
  const { voiceOff } = r;
  if (voiceOff !== undefined && voiceOff !== true) return null;
  if (r.choice === undefined) return voiceOff === undefined ? {} : { voiceOff };
  const { choice, startedAt, endsAt } = r;
  if (!isRestChoice(choice)) return null;
  if ((startedAt !== undefined && !isTime(startedAt)) || (endsAt !== undefined && !isTime(endsAt)))
    return null;
  return {
    choice,
    ...(startedAt === undefined ? {} : { startedAt }),
    ...(endsAt === undefined ? {} : { endsAt }),
    ...(voiceOff === undefined ? {} : { voiceOff }),
  };
}

/** The break after a Focus record, whether it is ahead, running or over. */
function breakAfter({ choice, startedAt, endsAt }: RestRecord): FocusBreak | null {
  if (choice === undefined || !isFocusChoice(choice)) return null;
  if (startedAt === undefined || endsAt === undefined) return null;
  return {
    choice,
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
      a.voiceOff === b.voiceOff,
  });

  /** The running Rest at `now`, or null when off or ended; an ended record stays stored. */
  const get = (now = Date.now()): RunningRest | null => {
    const r = core.current();
    if (r.choice === undefined || (r.endsAt !== undefined && r.endsAt <= now)) return null;
    return { ...r } as RunningRest;
  };

  return {
    get,
    start(choice: RestChoice, opts: { now?: number } = {}): void {
      const now = opts.now ?? Date.now();
      const endsAt = restEndsAt(choice, now);
      core.commit({
        choice,
        startedAt: now,
        ...(endsAt === undefined ? {} : { endsAt }),
      });
    },
    /** Turns the running Focus's voice hold on or off; a Rest, an ended Focus or no Rest is unchanged. */
    setVoiceOff(off: boolean): void {
      core.update((r) => {
        const now = Date.now();
        if (r.choice === undefined || !isFocusChoice(r.choice)) return r;
        if (r.endsAt !== undefined && r.endsAt <= now) return r;
        if (off) return { ...r, voiceOff: true };
        const next = { ...r };
        delete next.voiceOff;
        return next;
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
