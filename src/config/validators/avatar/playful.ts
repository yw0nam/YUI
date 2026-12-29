/** Playful reactions knobs: menu resistance, control reaction, Look-away and window kick cooldowns. */
import { isObject } from "../shared";
import { num, positive, type SectionContext } from "./helpers";
import type { PlayfulConfig } from "./types";

// playful — menu resistance, control-reaction, Look-away and window kick cooldown timings.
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
    ] as const) {
      playful[field] = num(issues, rawPlayful, "playful", field, positive, "a finite number > 0");
    }
  }
  return playful;
}
