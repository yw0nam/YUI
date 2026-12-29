/** Idle push: a due push that a calm moment allows pushes or kicks a nearby window aside, then waits again. */

import type { PlayfulConfig } from "../../../../config/validators/avatar/types";
import type { MoodEmotion } from "../../../../settings/mood/mood-store";

export type WindowPushClip = "push" | "kick";

export interface IdlePushDeps {
  /** Pushes or kicks a nearby window aside; true once she has started. */
  pushNearby(clip: WindowPushClip): Promise<boolean>;
  /** The user's idle time (ms) from the latest os_idle_tick. */
  idleMs(): number;
  canStartMotion(): boolean;
  isFree(): boolean;
  etiquetteAllows(): boolean;
  /** Her Mood in force, or null when neutral. */
  mood(): MoodEmotion | null;
  /** A draw in [0, 1) for the wait. */
  random(): number;
  /** Read at use. */
  getConfig(): Pick<PlayfulConfig, "window_push_idle_ms" | "window_push_wait_min">;
  now?: () => number;
}

export interface IdlePush {
  /** Runs once per os_idle_tick. */
  onTick(): Promise<void>;
}

export function createIdlePush(_deps: IdlePushDeps): IdlePush {
  return {
    async onTick() {},
  };
}
