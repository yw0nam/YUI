/** What the armchair scene shows, what it reports back, and the chair clips. */

import type { EmotionId } from "../../contract";

export type ArmchairRest = "watch" | "light_doze" | "deep_doze";

/** What the armchair scene shows; the feature slice decides it and the renderer performs it. */
export interface ArmchairPresentation {
  rest: ArmchairRest;
  reducedMotion: boolean;
  /** A turn has run, or speech was owed, since she last dozed; a wake by one does not nod back toward sleep. */
  turnSinceDoze: boolean;
  /** The face she wakes with from each doze; null: none. */
  wakeFaces: { light: EmotionId | null; deep: EmotionId | null };
}

/** `sat`: she is in the chair. `light_doze` / `deep_doze`: she comes to that doze loop. `awake`: her eyes are open again. `left`: she no longer sits in it, whether she stood up or was taken. `failed`: the chair or a clip did not load, and she stands. */
export type ArmchairEvent = "sat" | "light_doze" | "deep_doze" | "awake" | "left" | "failed";

/** Registered clip ids of the armchair scene. */
export const CHAIR_CLIP = {
  sitDown: "chair_sit_down",
  watchIn: "chair_watch_in",
  watch: "chair_watch",
  dozeInLight: "chair_doze_in_01",
  dozeLight: "chair_doze_01",
  wakeLight: "chair_wake_01",
  dozeInDeep: "chair_doze_in_02",
  dozeDeep: "chair_doze_02",
  wakeDeep: "chair_wake_02",
  standUp: "chair_stand_up",
} as const;

export const CHAIR_CLIP_IDS: ReadonlySet<string> = new Set(Object.values(CHAIR_CLIP));
