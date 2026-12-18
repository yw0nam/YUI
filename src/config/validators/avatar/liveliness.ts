/** Ambient liveliness timing, amplitudes, and clip attenuation. */
import { isObject } from "../shared";
import { num, requireOrder, type SectionContext } from "./helpers";
import type { LivelinessKnobs } from "./types";

// liveliness — at-rest blink, drift, look-around, sentence accent and clip attenuation.
export function validateLiveliness(
  raw: Record<string, unknown>,
  ctx: SectionContext,
): Partial<LivelinessKnobs> {
  const { issues } = ctx;
  const liveliness: Partial<LivelinessKnobs> = {};
  const rawLiveliness = raw.liveliness;
  if (!isObject(rawLiveliness)) {
    issues.push(`liveliness must be an object (got: ${JSON.stringify(rawLiveliness)})`);
    return liveliness;
  }
  const ranged = (
    key: keyof LivelinessKnobs,
    min: number,
    max: number,
    minInclusive: boolean,
  ): void => {
    liveliness[key] = num(
      issues,
      rawLiveliness,
      "liveliness",
      key,
      (v) => (minInclusive ? v >= min : v > min) && v <= max,
      `a finite number in ${minInclusive ? "[" : "("}${min}, ${max}]`,
    );
  };
  const deg = (key: keyof LivelinessKnobs): void => ranged(key, 0, 45, true);
  const unit = (key: keyof LivelinessKnobs): void => ranged(key, 0, 1, true);
  const seconds = (key: keyof LivelinessKnobs): void => ranged(key, 0, 600, false);
  const millis = (key: keyof LivelinessKnobs): void => ranged(key, 0, 60000, false);

  seconds("blink_median_s");
  ranged("blink_sigma", 0, 3, false);
  seconds("blink_min_s");
  seconds("blink_max_s");
  millis("blink_close_ms");
  millis("blink_hold_ms");
  millis("blink_open_ms");
  unit("double_blink_chance");
  millis("double_blink_gap_min_ms");
  millis("double_blink_gap_max_ms");
  millis("gaze_shift_blink_cooldown_ms");
  seconds("breath_period_s");
  deg("breath_deg");
  unit("breath_spine_share");
  seconds("sway_min_period_s");
  seconds("sway_max_period_s");
  deg("sway_head_yaw_deg");
  deg("sway_head_pitch_deg");
  deg("sway_head_roll_deg");
  deg("sway_spine_pitch_deg");
  deg("sway_spine_roll_deg");
  seconds("look_min_s");
  seconds("look_max_s");
  seconds("look_hold_min_s");
  seconds("look_hold_max_s");
  deg("look_yaw_deg");
  deg("look_pitch_deg");
  ranged("look_smooth", 0, 1000, false);
  deg("accent_nod_min_deg");
  deg("accent_nod_max_deg");
  deg("accent_tilt_min_deg");
  deg("accent_tilt_max_deg");
  millis("accent_min_ms");
  millis("accent_max_ms");
  millis("accent_cooldown_ms");
  millis("clip_ramp_ms");
  unit("clip_breath_weight");

  requireOrder(
    issues,
    "liveliness",
    "blink_min_s",
    liveliness.blink_min_s,
    "blink_median_s",
    liveliness.blink_median_s,
  );
  requireOrder(
    issues,
    "liveliness",
    "blink_median_s",
    liveliness.blink_median_s,
    "blink_max_s",
    liveliness.blink_max_s,
  );
  requireOrder(
    issues,
    "liveliness",
    "double_blink_gap_min_ms",
    liveliness.double_blink_gap_min_ms,
    "double_blink_gap_max_ms",
    liveliness.double_blink_gap_max_ms,
  );
  requireOrder(
    issues,
    "liveliness",
    "sway_min_period_s",
    liveliness.sway_min_period_s,
    "sway_max_period_s",
    liveliness.sway_max_period_s,
  );
  requireOrder(
    issues,
    "liveliness",
    "look_min_s",
    liveliness.look_min_s,
    "look_max_s",
    liveliness.look_max_s,
  );
  requireOrder(
    issues,
    "liveliness",
    "look_hold_min_s",
    liveliness.look_hold_min_s,
    "look_hold_max_s",
    liveliness.look_hold_max_s,
  );
  requireOrder(
    issues,
    "liveliness",
    "accent_nod_min_deg",
    liveliness.accent_nod_min_deg,
    "accent_nod_max_deg",
    liveliness.accent_nod_max_deg,
  );
  requireOrder(
    issues,
    "liveliness",
    "accent_tilt_min_deg",
    liveliness.accent_tilt_min_deg,
    "accent_tilt_max_deg",
    liveliness.accent_tilt_max_deg,
  );
  requireOrder(
    issues,
    "liveliness",
    "accent_min_ms",
    liveliness.accent_min_ms,
    "accent_max_ms",
    liveliness.accent_max_ms,
  );
  return liveliness;
}
