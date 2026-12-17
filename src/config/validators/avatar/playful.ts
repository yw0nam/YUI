/** Playful reactions knobs: menu resistance and control reaction cooldowns. */
import type { SectionContext } from "./helpers";
import type { PlayfulConfig } from "./types";

// playful — menu resistance and control-reaction timing.
export function validatePlayful(
  _raw: Record<string, unknown>,
  _ctx: SectionContext,
): Partial<PlayfulConfig> {
  return {};
}
