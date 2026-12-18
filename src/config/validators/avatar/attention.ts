/** Conversation attention gaze angles, timings and roll damping. */
import { isObject } from "../shared";
import { num, requireOrder, type SectionContext } from "./helpers";
import type { AttentionKnobs } from "./types";

// attention — gaze offsets, head roll and timings for the conversation phases.
export function validateAttention(
  raw: Record<string, unknown>,
  ctx: SectionContext,
): Partial<AttentionKnobs> {
  const { issues } = ctx;
  const attention: Partial<AttentionKnobs> = {};
  const rawAttention = raw.attention;
  if (!isObject(rawAttention)) {
    issues.push(`attention must be an object (got: ${JSON.stringify(rawAttention)})`);
    return attention;
  }
  const ranged = (
    key: keyof AttentionKnobs,
    min: number,
    max: number,
    minInclusive: boolean,
  ): void => {
    attention[key] = num(
      issues,
      rawAttention,
      "attention",
      key,
      (v) => (minInclusive ? v >= min : v > min) && v <= max,
      `a finite number in ${minInclusive ? "[" : "("}${min}, ${max}]`,
    );
  };
  const deg = (key: keyof AttentionKnobs): void => ranged(key, 0, 45, true);
  const seconds = (key: keyof AttentionKnobs): void => ranged(key, 0, 600, false);
  const optionalSeconds = (key: keyof AttentionKnobs): void => ranged(key, 0, 600, true);

  deg("composing_roll_deg");
  ranged("roll_smooth", 0, 1000, false);
  seconds("listening_avert_s");
  seconds("listening_avert_gap_s");
  seconds("listening_nod_min_s");
  seconds("listening_nod_max_s");
  deg("waiting_avert_yaw_min_deg");
  deg("waiting_avert_yaw_max_deg");
  deg("waiting_avert_pitch_min_deg");
  deg("waiting_avert_pitch_max_deg");
  seconds("waiting_hold_min_s");
  seconds("waiting_hold_max_s");
  optionalSeconds("waiting_front_s");
  seconds("speaking_avert_min_s");
  seconds("speaking_avert_max_s");
  seconds("speaking_avert_gap_min_s");
  seconds("speaking_avert_gap_max_s");
  optionalSeconds("speaking_linger_s");
  deg("avert_yaw_min_deg");
  deg("avert_yaw_max_deg");
  deg("avert_pitch_down_deg");

  const order = (minKey: keyof AttentionKnobs, maxKey: keyof AttentionKnobs): void =>
    requireOrder(issues, "attention", minKey, attention[minKey], maxKey, attention[maxKey]);
  order("listening_nod_min_s", "listening_nod_max_s");
  order("waiting_avert_yaw_min_deg", "waiting_avert_yaw_max_deg");
  order("waiting_avert_pitch_min_deg", "waiting_avert_pitch_max_deg");
  order("waiting_hold_min_s", "waiting_hold_max_s");
  order("speaking_avert_min_s", "speaking_avert_max_s");
  order("speaking_avert_gap_min_s", "speaking_avert_gap_max_s");
  order("avert_yaw_min_deg", "avert_yaw_max_deg");
  return attention;
}
