/** Ambient liveliness timing, amplitudes, and clip attenuation. */
import type { SectionContext } from "./helpers";
import type { LivelinessKnobs } from "./types";

// liveliness — at-rest blink, drift, look-around, sentence accent and clip attenuation.
export function validateLiveliness(
  _raw: Record<string, unknown>,
  _ctx: SectionContext,
): Partial<LivelinessKnobs> {
  return {};
}