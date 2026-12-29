/** Idle push: a due push that a calm moment allows pushes or kicks a nearby window aside, then waits again. */

import { randRange } from "../../../../ambient/liveliness/cues";
import type { PlayfulConfig } from "../../../../config/validators/avatar/types";
import type { WindowPushAction } from "../../../../contract";
import { createLogger } from "../../../../logger";
import type { MoodEmotion } from "../../../../settings/mood/mood-store";

const log = createLogger("idle-push");

export interface IdlePushDeps {
  /** Pushes or kicks a nearby window aside; true once she has started. */
  pushNearby(clip: WindowPushAction): Promise<boolean>;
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

/** Delay after a push that found no window before listing windows again. */
const RETRY_MS = 60_000;

const CLIP_BY_MOOD: Record<MoodEmotion, WindowPushAction | null> = {
  happy: "push",
  relaxed: "push",
  angry: "kick",
  sad: null,
  sleepy: null,
  embarrassed: null,
};

export function createIdlePush(deps: IdlePushDeps): IdlePush {
  const now = deps.now ?? Date.now;
  const waitMs = (): number => {
    const [lo, hi] = deps.getConfig().window_push_wait_min;
    return randRange(lo * 60_000, hi * 60_000, deps.random);
  };
  let nextAt = now() + waitMs();
  let running = false;

  return {
    async onTick() {
      if (running || now() < nextAt) return;
      if (deps.idleMs() < deps.getConfig().window_push_idle_ms) return;
      if (!deps.canStartMotion() || !deps.isFree() || !deps.etiquetteAllows()) return;
      const mood = deps.mood();
      const clip = mood === null ? "push" : CLIP_BY_MOOD[mood];
      if (clip === null) return;
      running = true;
      try {
        if (await deps.pushNearby(clip)) nextAt = now() + waitMs();
        else nextAt = now() + RETRY_MS;
      } catch (err) {
        log.warn("push_failed", { error: String(err) });
      } finally {
        running = false;
      }
    },
  };
}
