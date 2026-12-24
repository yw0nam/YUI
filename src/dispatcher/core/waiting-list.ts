/**
 * Waiting list — the self-started candidates that cannot speak now, ranked by class, then oldest.
 *
 * Pure: no clock, no I/O. Keep rules run on `add`: the newest idle cue per cue id, the newest
 * three screen reactions, then at most ten entries (the lowest class, then the oldest, leave first).
 * Signal groups never enter; they stay in their own buffers.
 */

import type { BusEnvelope } from "./event-bus";
import {
  familyRulesOf,
  resolveTriggerFamily,
  type WaitClass,
  type WaitExpiryKind,
} from "./trigger-family";

export interface WaitingEntry {
  /** Short and stable for the entry's life: `w1`, `w2`, … */
  id: string;
  env: BusEnvelope;
  cls: WaitClass;
  /** Epoch ms the entry stops waiting at; absent for the on-activity entries. */
  expiresAt?: number;
  /** Expires on the next user activity: idle cues, gesture reactions, screen reactions. */
  onActivity: boolean;
}

export interface WaitingList {
  add(env: BusEnvelope): { entry: WaitingEntry; evicted: WaitingEntry[] };
  expire(now: number): WaitingEntry[];
  expireOnActivity(): WaitingEntry[];
  /** Removes and returns the entries `pred` accepts, asked once per entry in rank order. */
  take(pred: (entry: WaitingEntry) => boolean): WaitingEntry[];
  /** Returns taken entries unchanged, ids and times kept. */
  putBack(entries: readonly WaitingEntry[]): void;
  /** Every entry in rank order. */
  snapshot(): WaitingEntry[];
}

const MAX_ENTRIES = 10;
const MAX_SCREEN = 3;
const RANK: Record<WaitClass, number> = { now: 0, scheduled: 1, room: 2 };

const byRank = (a: WaitingEntry, b: WaitingEntry): number =>
  RANK[a.cls] - RANK[b.cls] || a.env.ts - b.env.ts;

function endOfLocalDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

/** How long a relation shift stays worth a turn after it happened. */
const RELATION_SHIFT_MS = 30 * 60_000;

/** The first meeting and addressed lines last their local day; a schedule cue until the `expires_at` its source stamps; a relation shift 30 minutes. */
function expiresAtOf(env: BusEnvelope, expiry: WaitExpiryKind): number | undefined {
  switch (expiry) {
    case "relation_shift":
      return env.ts + RELATION_SHIFT_MS;
    case "end_of_day":
      return endOfLocalDay(env.ts);
    case "payload_expires_at": {
      const at = env.payload?.expires_at;
      return typeof at === "number" ? at : undefined;
    }
    case "none":
      return undefined;
  }
}

const isIdleCue = (env: BusEnvelope): boolean => resolveTriggerFamily(env) === "idle_cue";

/** A noticed reason waits until it is withdrawn or sent; user activity does not end it. */
const isNoticedReason = (env: BusEnvelope): boolean => {
  const f = resolveTriggerFamily(env);
  return f === "noticed" || f === "noticed_urgent";
};

const isScreenReaction = (env: BusEnvelope): boolean => {
  const f = resolveTriggerFamily(env);
  return f === "screen_app_switched" || f === "screen_long_session";
};

export function createWaitingList(): WaitingList {
  let entries: WaitingEntry[] = [];
  let nextId = 1;

  /** Removes and returns the entries `pred` accepts, asking it once per entry in rank order. */
  function remove(pred: (entry: WaitingEntry) => boolean): WaitingEntry[] {
    const gone = new Set(entries.sort(byRank).filter(pred));
    entries = entries.filter((e) => !gone.has(e));
    return [...gone];
  }

  return {
    add(env) {
      const family = resolveTriggerFamily(env);
      const rules = familyRulesOf(family);
      const cls = rules.waitClass;
      const entry: WaitingEntry = {
        id: `w${nextId++}`,
        env,
        cls,
        expiresAt: expiresAtOf(env, rules.expiry),
        onActivity:
          !isNoticedReason(env) &&
          (cls === "room" ||
            family === "touch" ||
            family === "moved" ||
            family === "fell" ||
            family === "self_fall_dropped"),
      };
      const evicted = isIdleCue(env)
        ? remove((e) => isIdleCue(e.env) && e.env.payload?.cue_id === env.payload?.cue_id)
        : [];
      entries.push(entry);
      const screens = entries.filter((e) => isScreenReaction(e.env)).sort(byRank);
      const oldScreens = new Set(screens.slice(0, -MAX_SCREEN));
      evicted.push(...remove((e) => oldScreens.has(e)));
      while (entries.length > MAX_ENTRIES) {
        const worst = entries.reduce((w, e) =>
          RANK[e.cls] > RANK[w.cls] || (RANK[e.cls] === RANK[w.cls] && e.env.ts < w.env.ts) ? e : w,
        );
        evicted.push(...remove((e) => e === worst));
      }
      return { entry, evicted };
    },
    expire: (now) => remove((e) => e.expiresAt !== undefined && e.expiresAt <= now),
    expireOnActivity: () => remove((e) => e.onActivity),
    take: remove,
    putBack(back) {
      entries.push(...back);
    },
    snapshot: () => [...entries].sort(byRank),
  };
}
