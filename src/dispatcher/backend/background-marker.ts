/** Placeholder user-content text a turn with no real user utterance carries into the backend prompt. */

import type { TriggerMeta } from "../../contract";
import type { BusEnvelope } from "../core/event-bus";
import { resolveTriggerFamily, type Tier2TriggerFamily } from "../core/trigger-family";

/**
 * Interpolated into the user turn, so a hostile name can't forge structure. Collapsing whitespace
 * keeps the marker one line and the clamp keeps it a name; `trigger.addressed.from` still carries
 * it verbatim.
 */
const NAME_MAX = 40;
const speakerName = (raw: string): string => raw.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);

const FALLBACK_MARKER = "(something just caught your attention)";

type MarkerEnv = Pick<BusEnvelope, "source" | "event_name" | "payload">;

const GESTURE_MARKERS: Record<string, string> = {
  "proactive.tap_bored": "(I keep poking at you)",
  "proactive.head_pat": "(I just patted your head)",
  "proactive.drag_held": "(I keep dragging you around)",
  "proactive.window_sit": "(I just sat you down on a window's edge)",
  "proactive.peek": "(I left you peeking out from the side of a window)",
  "proactive.dropped": "(I just dropped you from mid-air)",
};

const signalsMarker = (env: MarkerEnv): string =>
  env.event_name === "signals.catchup"
    ? "(signals piled up for you)"
    : "(a few signals batched up for you)";

const gestureMarker = (env: MarkerEnv): string =>
  env.event_name.startsWith("proactive.touch_")
    ? "(I just poked you)"
    : (GESTURE_MARKERS[env.event_name] ?? FALLBACK_MARKER);

const BACKGROUND_MARKERS = {
  idle_cue: () => "(I've gone quiet for a while)",
  touch: gestureMarker,
  moved: gestureMarker,
  fell: gestureMarker,
  self_fall_dropped: gestureMarker,
  screen_app_switched: () => "(I just moved over to something else on my screen)",
  screen_long_session: () => "(I've been in the same thing on my screen for a while)",
  schedule_cue: () => "(it's the time of day you check in on me)",
  signals_timer_batch: signalsMarker,
  signals_thread_reaction: signalsMarker,
  signals_urgent: (env) =>
    env.event_name === "signals.urgent_catchup"
      ? "(urgent things piled up for you)"
      : "(something urgent just came in for you)",
  addressed: (_env, trigger) =>
    trigger.addressed
      ? `(${speakerName(trigger.addressed.from)} just spoke to you)`
      : FALLBACK_MARKER,
  first_activity: () => "(I've just started my day)",
  user_turn: () => FALLBACK_MARKER,
  relation_shift: () => FALLBACK_MARKER,
  focus_ended: () => FALLBACK_MARKER,
  ui_resisted: () => "(you playfully pushed away my button)",
  ui_quit_cancelled: () => "(I decided not to quit after all)",
  ui_control_changed: () => "(I just changed one of your controls)",
} satisfies Record<Tier2TriggerFamily, (env: MarkerEnv, trigger: TriggerMeta) => string>;

/**
 * User message for non-user turns (no user_text) — a short, per-trigger notice. Delivered in a
 * role: "user" message, so it is written from the user's POV: "I" is the user, "you" is the
 * agent. Describes what happened, never how to respond (firing ≠ judgment). The only payload
 * interpolation is the speaking character's name on an addressed turn.
 */
export function backgroundMarker(env: MarkerEnv, trigger: TriggerMeta): string {
  const family = resolveTriggerFamily(env);
  return family === null ? FALLBACK_MARKER : BACKGROUND_MARKERS[family](env, trigger);
}
