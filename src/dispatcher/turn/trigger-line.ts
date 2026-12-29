/** Why she spoke: the line a self-started turn's bubble shows, or null for a turn it does not name. */

import { focusPayloadOf } from "../core/classify";
import type { BusEnvelope } from "../core/event-bus";
import { resolveTriggerFamily, type Tier2TriggerFamily } from "../core/trigger-family";

/** Catalog lookup for the line's fixed phrases; ui's `t` satisfies it. */
export type Translate = (key: string, vars?: Record<string, string | number>) => string;

function payloadText(env: BusEnvelope, key: string): string | null {
  const value = env.payload?.[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

const none = (): null => null;

const TRIGGER_LINE_BY_FAMILY = {
  schedule_cue: (env) => {
    const time = payloadText(env, "time");
    const label = payloadText(env, "label");
    return time !== null && label !== null ? `${time} ${label}` : null;
  },
  idle_cue: (env) => payloadText(env, "label"),
  noticed: (env) => payloadText(env, "label"),
  noticed_urgent: (env) => payloadText(env, "label"),
  first_activity: (_env, translate) => translate("bubble.trigger_first_meeting"),
  screen_app_switched: (env, translate) => {
    const app = payloadText(env, "app");
    return app !== null ? translate("bubble.trigger_screen", { app }) : null;
  },
  addressed: (env, translate) => {
    const from = payloadText(env, "name");
    return from !== null ? translate("bubble.trigger_addressed", { name: from }) : null;
  },
  focus_ended: (env, translate) => {
    const focus = focusPayloadOf(env);
    if (!focus) return null;
    return focus.ended_early
      ? translate("bubble.trigger_focus_early", {
          elapsed: focus.elapsed_min,
          planned: focus.planned_min,
        })
      : translate("bubble.trigger_focus_finished", { planned: focus.planned_min });
  },
  focus_break_ended: (_env, translate) => translate("bubble.trigger_focus_break_ended"),
  user_turn: none,
  touch: none,
  moved: none,
  fell: none,
  self_fall_dropped: none,
  screen_long_session: none,
  signals_timer_batch: none,
  signals_thread_reaction: none,
  signals_urgent: none,
  relation_shift: none,
  ui_resisted: none,
  ui_quit_cancelled: none,
  ui_control_changed: none,
  letter_thrown_away: none,
  window_kicked: none,
} satisfies Record<Tier2TriggerFamily, (env: BusEnvelope, translate: Translate) => string | null>;

function ownLineOf(env: BusEnvelope, translate: Translate): string | null {
  const family = resolveTriggerFamily(env);
  return family === null ? null : TRIGGER_LINE_BY_FAMILY[family](env, translate);
}

export function triggerLineOf(env: BusEnvelope, translate: Translate): string | null {
  if (resolveTriggerFamily(env) === "user_turn") return null;
  const line = ownLineOf(env, translate);
  const raw = env.payload?.waited;
  if (!Array.isArray(raw)) return line;
  const members = raw.filter(
    (member): member is BusEnvelope =>
      typeof (member as BusEnvelope | null)?.event_name === "string" &&
      typeof (member as BusEnvelope).ts === "number",
  );
  const first =
    line ?? members.map((member) => ownLineOf(member, translate)).find((text) => text !== null);
  if (first === null || first === undefined) return null;
  const groups = Array.isArray(env.payload?.signals) ? env.payload.signals.length : 0;
  const rest = members.length + groups;
  return rest > 0 ? `${first} +${rest}` : first;
}
