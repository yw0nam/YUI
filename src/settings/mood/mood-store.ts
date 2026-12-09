/** One character's Mood under yui.<id>.mood: the stored record, its read-time decay and its floor. */
import type { PersistedStorage } from "../persisted-store";

/** The emotions a Mood can last in. */
export const MOOD_EMOTIONS = [
  "sad",
  "happy",
  "relaxed",
  "sleepy",
  "angry",
  "embarrassed",
] as const;
export type MoodEmotion = (typeof MOOD_EMOTIONS)[number];

/** The strengths set_mood accepts. */
export const MOOD_INTENSITIES = ["low", "medium", "high"] as const;
export type MoodIntensity = (typeof MOOD_INTENSITIES)[number];

export type MoodBand = "low" | "medium" | "high";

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
  floor_at: number;
}

export type MoodStorage = PersistedStorage<MoodRecord | null>;

export function createMoodStore(_opts?: { storage?: MoodStorage }) {
  return {
    read(_nowMs: number): ActiveMood | null {
      return undefined as unknown as ActiveMood | null;
    },
    set(
      _input: { emotion_id: MoodEmotion; intensity: MoodIntensity; reason: string },
      _nowMs: number,
    ): ActiveMood {
      return undefined as unknown as ActiveMood;
    },
    clear(): void {},
    reloadFromStorage(): void {},
    subscribe(_cb: (record: MoodRecord | null) => void): () => void {
      return () => {};
    },
    dispose(): void {},
  };
}

export type MoodStore = ReturnType<typeof createMoodStore>;

export function localStorageMood(_opts?: { presetId?: string }): MoodStorage {
  return undefined as unknown as MoodStorage;
}
