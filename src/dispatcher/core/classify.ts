/** Pure classification of a bus envelope into tier and target, and the family-rule predicates. */
import type { TriggerMeta } from "../../contract";
import type { UserTurnRouted } from "../../io/bridge/settings-bridge";
import type { BusEnvelope } from "./event-bus";
import {
  type DndPolicy,
  familyRulesOf,
  resolveTriggerFamily,
  type WaitClass,
} from "./trigger-family";

export type Classification =
  | { tier: 1; target: "tier1" }
  | { tier: 2; target: "backend_caller" }
  | { target: "drop" };

/**
 * classify. Only handled events are routed; the rest are dropped (= no-op).
 * Tap reactions are handled as tier1 local events.
 */
export function classify(env: BusEnvelope): Classification {
  if (resolveTriggerFamily(env) !== null) return { tier: 2, target: "backend_caller" };
  const n = env.event_name;
  if (
    n === "user.drag_start" ||
    n === "user.drag_end" ||
    n === "user.tap" ||
    n === "user.tap_region" ||
    n === "user.tap_spam" ||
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
    n === "avatar.fall_start" ||
    n === "avatar.fall_end" ||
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

/** Whether the proactive gap holds this envelope. */
export function isPaced(env: BusEnvelope): boolean {
  return familyRulesOf(resolveTriggerFamily(env)).paced;
}

/** What do-not-disturb does to this envelope: holds self-fired triggers, drops a self-started fall, passes the rest. */
export function dndPolicyOf(env: BusEnvelope): DndPolicy {
  if (env.dnd_override === true) return "pass";
  return familyRulesOf(resolveTriggerFamily(env)).dnd;
}

/** A grouped-signals turn; it never waits in the list, its groups stay in their buffers. */
export const isSignalsEvent = (env: BusEnvelope): boolean => {
  const f = resolveTriggerFamily(env);
  return f === "signals_timer_batch" || f === "signals_thread_reaction" || f === "signals_urgent";
};

/** A self-started candidate: a tier-2 envelope that is not a user turn, a signals event or a Focus or break end. */
export const isCandidate = (env: BusEnvelope): boolean => {
  const f = resolveTriggerFamily(env);
  return f !== null && f !== "user_turn" && !isFocusTurn(env) && !isSignalsEvent(env);
};

/** Whether a candidate waits for the user to be present: all but gesture reactions and addressed lines, which speak to her directly, and what the user asked for. */
export const waitsForPresence = (env: BusEnvelope): boolean =>
  env.dnd_override !== true && familyRulesOf(resolveTriggerFamily(env)).waitsForPresence;

const goalOf = (env: Pick<BusEnvelope, "payload">): { goal?: string } => {
  const goal = env.payload?.goal;
  return typeof goal === "string" && goal !== "" ? { goal } : {};
};

export function focusPayloadOf(env: BusEnvelope): TriggerMeta["focus"] | undefined {
  if (resolveTriggerFamily(env) !== "focus_ended") return undefined;
  const { planned_min, elapsed_min, ended_early, break_min } = env.payload ?? {};
  if (
    (planned_min !== 25 && planned_min !== 50) ||
    typeof elapsed_min !== "number" ||
    !Number.isFinite(elapsed_min) ||
    elapsed_min < 0 ||
    typeof ended_early !== "boolean" ||
    typeof break_min !== "number"
  ) {
    return undefined;
  }
  return { planned_min, elapsed_min, ended_early, ...goalOf(env), break_min };
}

export function focusBreakPayloadOf(env: BusEnvelope): TriggerMeta["focus_break_ended"] {
  if (resolveTriggerFamily(env) !== "focus_break_ended") return undefined;
  const planned_min = env.payload?.planned_min;
  if (planned_min !== 25 && planned_min !== 50) return undefined;
  return { planned_min, ...goalOf(env) };
}

/** Waiting-list rank of a candidate by its family. */
export function waitClassOf(env: BusEnvelope): WaitClass {
  return familyRulesOf(resolveTriggerFamily(env)).waitClass;
}

const INSTANT_REPLY_EVENT_NAMES = new Set([
  "proactive.head_pat",
  "proactive.drag_held",
  "proactive.window_sit",
  "proactive.peek",
  "proactive.dropped",
]);

/**
 * Instant replies are immediate reactions to physical interaction, or to the user's answer in the
 * Quit take — they skip the TTFT thinking filler, since a deliberative "thinking" bridge before an
 * instant reply feels wrong. Client-only render policy; never sent to the backend.
 */
export function isInstantReplyTurn(
  env: Pick<BusEnvelope, "source" | "event_name" | "payload">,
): boolean {
  const family = resolveTriggerFamily(env);
  return (
    family === "ui_quit_cancelled" ||
    family === "fell" ||
    family === "self_fall_dropped" ||
    ((family === "touch" || family === "moved") &&
      (env.event_name.startsWith("proactive.touch_") ||
        INSTANT_REPLY_EVENT_NAMES.has(env.event_name)))
  );
}

/** A Focus or break end; it skips the thinking filler, so a retry with no backend makes no sound. */
export function isFocusTurn(env: Pick<BusEnvelope, "source" | "event_name" | "payload">): boolean {
  const family = resolveTriggerFamily(env);
  return family === "focus_ended" || family === "focus_break_ended";
}

const USER_GESTURES = new Set(["user.tap", "user.tap_region", "user.pat_start", "user.drag_start"]);

/** A user turn or a gesture on her: the activity that ends the on-activity waiting entries. */
export function isUserActivity(env: BusEnvelope): boolean {
  return userTurnSourceOf(env) !== undefined || USER_GESTURES.has(env.event_name);
}
