/** One character's Mood under yui.<id>.mood: the stored record, its read-time decay and its floor. */

import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";
import { resolveStorageKey } from "../preset/preset-keys";

/** The emotions a Mood can last in; the beat-only ids never become one. */
export const MOOD_EMOTIONS = ["sad", "happy", "relaxed", "sleepy", "angry", "embarrassed"] as const;
export type MoodEmotion = (typeof MOOD_EMOTIONS)[number];

/** The strengths set_mood accepts. */
export const MOOD_INTENSITIES = ["low", "medium", "high"] as const;
export type MoodIntensity = (typeof MOOD_INTENSITIES)[number];

export type MoodBand = "low" | "medium" | "high";

const MOOD_KEY = "yui.mood";

/** The level each strength starts at. */
const INTENSITY_LEVEL: Record<MoodIntensity, number> = { low: 0.3, medium: 0.55, high: 0.85 };
/** How many minutes the level halves in. */
const HALF_LIFE_MINUTES: Record<MoodEmotion, number> = {
  sad: 100,
  happy: 60,
  relaxed: 60,
  sleepy: 60,
  angry: 40,
  embarrassed: 20,
};
/** Under this level the Mood reads as none; at or above it, it reads. */
const FLOOR = 0.2;
/** The level cutoffs of the low and medium bands; anything above the second is high. */
const LOW_MAX = 0.45;
const MEDIUM_MAX = 0.75;
const MINUTE = 60_000;

export interface MoodRecord {
  emotion_id: MoodEmotion;
  intensity: MoodIntensity;
  reason: string;
  updated_at: number;
}

export interface ActiveMood {
  emotion_id: MoodEmotion;
  band: MoodBand;
  reason: string;
  updated_at: number;
  /** The first whole epoch ms at which the Mood reads as none. */
  floor_at: number;
}

/** The stored Mood, or the empty record a cleared one leaves; a reload rejects a stored null. */
export type StoredMood = MoodRecord | Record<string, never>;

export type MoodStorage = PersistedStorage<StoredMood>;

function isMoodEmotion(v: unknown): v is MoodEmotion {
  return MOOD_EMOTIONS.includes(v as MoodEmotion);
}

function isMoodIntensity(v: unknown): v is MoodIntensity {
  return MOOD_INTENSITIES.includes(v as MoodIntensity);
}

function isMoodRecord(stored: StoredMood): stored is MoodRecord {
  return "emotion_id" in stored;
}

/** The stored Mood, the empty record of a cleared one, or null for a value that is neither. */
function parse(raw: unknown): StoredMood | null {
  if (!isPlainObject(raw)) return null;
  const stored = raw as Record<string, unknown>;
  if (!("emotion_id" in stored)) return {};
  const { emotion_id, intensity, reason, updated_at } = stored;
  if (!isMoodEmotion(emotion_id) || !isMoodIntensity(intensity)) return null;
  if (typeof reason !== "string" || typeof updated_at !== "number") return null;
  return { emotion_id, intensity, reason, updated_at };
}

/** The level the record has decayed to at `nowMs`; a time before the write counts as no time passed. */
function levelOf(record: MoodRecord, nowMs: number): number {
  const halfLife = HALF_LIFE_MINUTES[record.emotion_id] * MINUTE;
  const elapsed = Math.max(0, nowMs - record.updated_at);
  return INTENSITY_LEVEL[record.intensity] * 0.5 ** (elapsed / halfLife);
}

function bandOf(level: number): MoodBand {
  if (level < LOW_MAX) return "low";
  if (level < MEDIUM_MAX) return "medium";
  return "high";
}

/** The reading a level gives: the band, and the first whole ms the level falls under the floor. */
function readingOf(record: MoodRecord, level: number): ActiveMood {
  const start = INTENSITY_LEVEL[record.intensity];
  const halfLife = HALF_LIFE_MINUTES[record.emotion_id] * MINUTE;
  return {
    emotion_id: record.emotion_id,
    band: bandOf(level),
    reason: record.reason,
    updated_at: record.updated_at,
    floor_at: record.updated_at + Math.ceil(halfLife * Math.log2(start / FLOOR)),
  };
}

/** One character's lasting Mood, written by set_mood and read as it decays. */
export function createMoodStore(opts?: { storage?: MoodStorage }) {
  const core = createPersistedStore<StoredMood>({
    storage: opts?.storage,
    defaults: {},
    parse,
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    clone: (v) => ({ ...v }),
  });

  return {
    read(nowMs: number): ActiveMood | null {
      const stored = core.current();
      if (!isMoodRecord(stored)) return null;
      const level = levelOf(stored, nowMs);
      return level < FLOOR ? null : readingOf(stored, level);
    },
    /** Replaces the record outright, so one write per turn is all a Mood holds. */
    set(
      input: { emotion_id: MoodEmotion; intensity: MoodIntensity; reason: string },
      nowMs: number,
    ): ActiveMood {
      const record: MoodRecord = {
        emotion_id: input.emotion_id,
        intensity: input.intensity,
        reason: input.reason.trim(),
        updated_at: nowMs,
      };
      core.commit(record);
      return readingOf(record, levelOf(record, nowMs));
    },
    clear(): void {
      core.commit({});
    },
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type MoodStore = ReturnType<typeof createMoodStore>;

/** `yui.mood` for this window's preset, or for `presetId` when a window shows another character. */
export function localStorageMood(opts?: { presetId?: string }): MoodStorage {
  if (!opts?.presetId) return localStorageStore<StoredMood>(MOOD_KEY);
  return localStorageStore<StoredMood>(resolveStorageKey(MOOD_KEY, opts.presetId), {
    resolve: false,
  });
}
