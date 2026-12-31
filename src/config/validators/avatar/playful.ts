/** Playful reactions knobs: menu resistance, control reaction, Look-away and window kick cooldowns, and the idle push timing. */
import { isObject } from "../shared";
import { num, positive, type SectionContext } from "./helpers";
import type { PlayfulConfig } from "./types";

// playful — menu resistance, control-reaction, Look-away and window kick cooldowns, and the idle push waits.
export function validatePlayful(
  raw: Record<string, unknown>,
  ctx: SectionContext,
): Partial<PlayfulConfig> {
  const { issues } = ctx;
  const playful: Partial<PlayfulConfig> = {};
  const rawPlayful = raw.playful;
  if (!isObject(rawPlayful)) {
    issues.push(`playful must be an object (got: ${JSON.stringify(rawPlayful)})`);
  } else {
    for (const field of [
      "resist_cooldown_ms",
      "control_reaction_cooldown_ms",
      "look_away_cooldown_ms",
      "window_kick_cooldown_ms",
      "window_push_idle_ms",
    ] as const) {
      playful[field] = num(issues, rawPlayful, "playful", field, positive, "a finite number > 0");
    }
    const rawWait = rawPlayful.window_push_wait_min;
    if (
      !Array.isArray(rawWait) ||
      rawWait.length !== 2 ||
      rawWait.some((v) => typeof v !== "number" || !Number.isFinite(v) || v <= 0) ||
      (rawWait[0] as number) > (rawWait[1] as number)
    ) {
      issues.push(
        `playful.window_push_wait_min must be an array of 2 finite numbers > 0 with lo<=hi (got: ${JSON.stringify(rawWait)})`,
      );
    } else {
      playful.window_push_wait_min = [rawWait[0] as number, rawWait[1] as number];
    }
  }
  return playful;
}
