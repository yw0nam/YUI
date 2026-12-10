/** Pure classification of a bus envelope into tier and target, plus the paced-source table. */
import type { TriggerMeta } from "../../contract";
import type { UserTurnRouted } from "../../io/bridge/settings-bridge";
import type { BusEnvelope } from "./event-bus";

export type Classification =
  | { tier: 1; target: "tier1" }
  | { tier: 2; target: "backend_caller" }
  | { target: "drop" };

/**
 * classify. Only handled events are routed; the rest are dropped (= no-op).
 * Tap reactions are handled as tier1 local events.
 */
export function classify(env: BusEnvelope): Classification {
  const n = env.event_name;
  if (n === "user.text_submitted" || n === "user.voice_segment_ready") {
    return { tier: 2, target: "backend_caller" };
  }
  if (n.startsWith("time_milestone.")) {
    return { tier: 2, target: "backend_caller" };
  }
  if (n.startsWith("proactive.")) {
    return { tier: 2, target: "backend_caller" };
  }
  if (n.startsWith("schedule.")) {
    return { tier: 2, target: "backend_caller" };
  }
  if (n.startsWith("addressed.")) {
    return { tier: 2, target: "backend_caller" };
  }
  if (n.startsWith("signals.")) {
    return { tier: 2, target: "backend_caller" };
  }
  if (n.startsWith("relation.")) {
    return { tier: 2, target: "backend_caller" };
  }
  if (n.startsWith("focus.")) {
    return { tier: 2, target: "backend_caller" };
  }
  if (
    n === "user.drag_start" ||
    n === "user.drag_end" ||
    n === "user.tap" ||
    n === "user.tap_region" ||
    n === "user.pat_start" ||
    n === "user.pat_end" ||
    n === "user.window_sit_enter" ||
    n === "user.window_sit_exit" ||
    n === "user.window_sit_drop" ||
    n === "user.peek_drop" ||
    n === "user.peek_exit" ||
    n === "avatar.walk_start" ||
    n === "avatar.walk_end" ||
    n === "avatar.climb_start" ||
    n === "avatar.climb_end" ||
    n === "avatar.window_sit" ||
    n === "avatar.jump" ||
    n === "user.fall_land"
  ) {
    return { tier: 1, target: "tier1" };
  }
  return { target: "drop" };
}

export const ADDRESSED_EVENT = "addressed.character";

export const isAddressedEvent = (env: Pick<BusEnvelope, "event_name">): boolean =>
  env.event_name.startsWith("addressed.");

/** Source of a user-initiated turn (typed vs voice) — filters onUserTurnFailed targets and hints routing.
 * Other triggers such as proactive/schedule are undefined (§274, not a UI error-surface target). */
export type UserTurnSource = "text" | "voice";

export function userTurnSourceOf(env: BusEnvelope): UserTurnSource | undefined {
  if (env.event_name === "user.text_submitted") return "text";
  if (env.event_name === "user.voice_segment_ready") return "voice";
  return undefined;
}

/** The unified chat window's send id on a routed user envelope. */
export function sendIdOf(env: Pick<BusEnvelope, "payload">): string | undefined {
  const id = env.payload?.send_id;
  return typeof id === "string" ? id : undefined;
}

/** A routed user envelope the user spoke rather than typed. */
export function routedViaOf(env: Pick<BusEnvelope, "payload">): UserTurnRouted["via"] {
  return env.payload?.via === "voice" ? "voice" : undefined;
}

/** The unified chat window's recipient pick on a routed user envelope. */
export function mentionOf(env: Pick<BusEnvelope, "payload">): TriggerMeta["mention"] | undefined {
  const m = env.payload?.mention;
  return m === "character" || m === "everyone" ? m : undefined;
}

/**
 * Which sources the global proactive gap applies to. Loop cues, schedule and the buffered
 * inbox (signals) all push as timer_scheduler — except the urgent signals instance,
 * whose handle-now delivery a hold must not delay; screen transitions as screen_watcher;
 * gesture cues, typed/spoken input and the once-a-day milestone as os_event_watcher, and a
 * relation shift as relation_source, all pass ungated. Record forces a new source value to
 * answer paced-or-not at compile time.
 */
export const PACED_SOURCES: Record<BusEnvelope["source"], boolean> = {
  timer_scheduler: true,
  screen_watcher: true,
  os_event_watcher: false,
  user_input_source: false,
  urgent_signal_source: false,
  addressed_source: false,
  relation_source: false,
  focus_source: false,
};

/**
 * Which sources do-not-disturb holds whole. Record forces a new source value to answer
 * held-or-not at compile time. os_event_watcher is partial: only its self-fired milestone and
 * signals prefixes are held (see isDndHeld); its gesture cues pass.
 */
const DND_HELD_SOURCES: Record<BusEnvelope["source"], boolean> = {
  timer_scheduler: true,
  screen_watcher: true,
  os_event_watcher: false,
  user_input_source: false,
  urgent_signal_source: true,
  addressed_source: false,
  relation_source: true,
  focus_source: false,
};

/** Whether do-not-disturb holds this envelope: every self-fired trigger, never user input or gestures. */
export function isDndHeld(env: BusEnvelope): boolean {
  if (env.dnd_override === true) return false;
  if (DND_HELD_SOURCES[env.source]) return true;
  // os_event_watcher also carries the once-a-day milestone and the Thread turns a reaction fires.
  return (
    env.source === "os_event_watcher" &&
    (env.event_name.startsWith("time_milestone.") || env.event_name.startsWith("signals."))
  );
}

/** A gesture reaction: os_event_watcher's `proactive.*`, the cue a touch or a drag of hers fires. */
export const isGestureReaction = (env: BusEnvelope): boolean =>
  env.source === "os_event_watcher" && env.event_name.startsWith("proactive.");

/** A grouped-signals turn; it never waits in the list, its groups stay in their buffers. */
export const isSignalsEvent = (env: BusEnvelope): boolean => env.event_name.startsWith("signals.");

/**
 * A self-started candidate: a tier-2 envelope that is not a user turn, not a signals event and
 * not a Focus end — exactly what `handle()` sends to the waiting list or drops before it.
 */
export const isCandidate = (env: BusEnvelope): boolean =>
  classify(env).target === "backend_caller" &&
  userTurnSourceOf(env) === undefined &&
  !isSignalsEvent(env) &&
  env.source !== "focus_source";

/** Whether a candidate waits for the user to be present: all but gesture reactions and addressed lines, which speak to her directly. */
export const waitsForPresence = (env: BusEnvelope): boolean =>
  env.source !== "addressed_source" && env.source !== "focus_source" && !isGestureReaction(env);

/** Waiting-list rank of a self-started candidate, highest first. */
export type WaitClass = "now" | "scheduled" | "room";

/**
 * Ranks by producer and event family, never the bare event name: an idle cue id can equal a
 * gesture name, and `proactive.*` is an idle cue from timer_scheduler but a gesture reaction from
 * os_event_watcher.
 */
export function focusPayloadOf(
  env: Pick<BusEnvelope, "event_name" | "payload">,
): TriggerMeta["focus"] | undefined {
  if (!env.event_name.startsWith("focus.")) return undefined;
  const { planned_min, elapsed_min, ended_early } = env.payload ?? {};
  if (
    (planned_min !== 25 && planned_min !== 50) ||
    typeof elapsed_min !== "number" ||
    !Number.isFinite(elapsed_min) ||
    elapsed_min < 0 ||
    typeof ended_early !== "boolean"
  ) {
    return undefined;
  }
  return { planned_min, elapsed_min, ended_early };
}

export function waitClassOf(env: BusEnvelope): WaitClass {
  if (env.source === "addressed_source" || env.source === "relation_source") {
    return "now";
  }
  if (isGestureReaction(env)) return "now";
  if (env.source === "os_event_watcher" && env.event_name.startsWith("time_milestone.")) {
    return "now";
  }
  if (env.source === "timer_scheduler" && env.event_name.startsWith("schedule."))
    return "scheduled";
  return "room";
}

const USER_GESTURES = new Set(["user.tap", "user.tap_region", "user.pat_start", "user.drag_start"]);

/** A user turn or a gesture on her: the activity that ends the on-activity waiting entries. */
export function isUserActivity(env: BusEnvelope): boolean {
  return userTurnSourceOf(env) !== undefined || USER_GESTURES.has(env.event_name);
}
