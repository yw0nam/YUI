/** The one producer-aware reading of a tier-2 envelope: its trigger family and the rules each family carries. */
import type { BusEnvelope } from "./event-bus";

export type Tier2TriggerFamily =
  | "user_turn"
  | "idle_cue"
  | "schedule_cue"
  | "screen_app_switched"
  | "screen_long_session"
  | "gesture_reaction"
  | "first_activity"
  | "signals_timer_batch"
  | "signals_thread_reaction"
  | "signals_urgent"
  | "addressed"
  | "relation_shift"
  | "focus_ended";

/** Waiting-list rank of a self-started candidate, highest first. */
export type WaitClass = "now" | "scheduled" | "room";

export type WaitExpiryKind = "none" | "end_of_day" | "payload_expires_at" | "relation_shift";

export interface FamilyRules {
  /** The proactive gap holds it. */
  readonly paced: boolean;
  /** Do-not-disturb holds it. */
  readonly dndHeld: boolean;
  /** It waits for the user to be present. */
  readonly waitsForPresence: boolean;
  readonly waitClass: WaitClass;
  readonly expiry: WaitExpiryKind;
}

/** An envelope no family claims waits in the room, without pacing, DND hold, or expiry. */
const DEFAULT_FAMILY_RULES: FamilyRules = {
  paced: false,
  dndHeld: false,
  waitsForPresence: true,
  waitClass: "room",
  expiry: "none",
};

export function familyRulesOf(family: Tier2TriggerFamily | null): FamilyRules {
  return family === null ? DEFAULT_FAMILY_RULES : FAMILY_RULES[family];
}

export const FAMILY_RULES = {
  user_turn: {
    paced: false,
    dndHeld: false,
    waitsForPresence: false,
    waitClass: "room",
    expiry: "none",
  },
  idle_cue: {
    paced: true,
    dndHeld: true,
    waitsForPresence: true,
    waitClass: "room",
    expiry: "none",
  },
  schedule_cue: {
    paced: true,
    dndHeld: true,
    waitsForPresence: true,
    waitClass: "scheduled",
    expiry: "payload_expires_at",
  },
  screen_app_switched: {
    paced: true,
    dndHeld: true,
    waitsForPresence: true,
    waitClass: "room",
    expiry: "none",
  },
  screen_long_session: {
    paced: true,
    dndHeld: true,
    waitsForPresence: true,
    waitClass: "room",
    expiry: "none",
  },
  gesture_reaction: {
    paced: false,
    dndHeld: false,
    waitsForPresence: false,
    waitClass: "now",
    expiry: "none",
  },
  first_activity: {
    paced: false,
    dndHeld: true,
    waitsForPresence: true,
    waitClass: "now",
    expiry: "end_of_day",
  },
  signals_timer_batch: {
    paced: true,
    dndHeld: true,
    waitsForPresence: true,
    waitClass: "room",
    expiry: "none",
  },
  signals_thread_reaction: {
    paced: false,
    dndHeld: true,
    waitsForPresence: true,
    waitClass: "room",
    expiry: "none",
  },
  signals_urgent: {
    paced: false,
    dndHeld: true,
    waitsForPresence: true,
    waitClass: "room",
    expiry: "none",
  },
  addressed: {
    paced: false,
    dndHeld: false,
    waitsForPresence: false,
    waitClass: "now",
    expiry: "end_of_day",
  },
  relation_shift: {
    paced: false,
    dndHeld: true,
    waitsForPresence: true,
    waitClass: "now",
    expiry: "relation_shift",
  },
  focus_ended: {
    paced: false,
    dndHeld: false,
    waitsForPresence: false,
    waitClass: "room",
    expiry: "none",
  },
} satisfies Record<Tier2TriggerFamily, FamilyRules>;

/**
 * Reads the family from the producer and the event family, never the bare event name: an idle cue
 * id can equal a gesture name, and `proactive.*` is an idle cue from timer_scheduler but a gesture
 * reaction from os_event_watcher. Null for an event no tier-2 turn carries.
 */
export function resolveTriggerFamily(
  env: Pick<BusEnvelope, "source" | "event_name" | "payload">,
): Tier2TriggerFamily | null {
  const n = env.event_name;
  if (n === "user.text_submitted" || n === "user.voice_segment_ready") return "user_turn";
  if (n.startsWith("time_milestone.")) return "first_activity";
  if (n.startsWith("schedule.")) return "schedule_cue";
  if (n.startsWith("addressed.")) return "addressed";
  if (n.startsWith("relation.")) return "relation_shift";
  if (n.startsWith("focus.")) return "focus_ended";
  if (n.startsWith("signals.")) {
    if (env.source === "urgent_signal_source") return "signals_urgent";
    return env.source === "os_event_watcher" ? "signals_thread_reaction" : "signals_timer_batch";
  }
  if (n.startsWith("proactive.")) {
    if (env.source === "os_event_watcher") return "gesture_reaction";
    if (env.source === "screen_watcher") {
      if (n === "proactive.screen_long_session") return "screen_long_session";
      if (n === "proactive.screen_app_switched") return "screen_app_switched";
    }
    return "idle_cue";
  }
  return null;
}
