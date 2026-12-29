/** Turns a TriggerMeta or a WaitedItem into the phrase after `trigger:` or `waited:`. */
import type {
  ControlReactionKind,
  Reacted,
  SignalGroup,
  TriggerMeta,
  WaitedItem,
} from "../../contract";
import { isBackendLine } from "../../contract";
import { oneLine, quoted } from "../../io/chat/one-line";
import {
  CONTEXT_WORDING_FIELDS,
  type ContextWordingKey,
  type ContextWordingOverrides,
} from "../../settings/backend/context-wording-settings";
import type { Tier2TriggerFamily } from "../core/trigger-family";
import { interpolateWording } from "./context-wording";
import { minutesSince } from "./state-snapshot";

export type TriggerItem = TriggerMeta | WaitedItem;

const FIELD_BY_KEY = new Map<ContextWordingKey, (typeof CONTEXT_WORDING_FIELDS)[number]>(
  CONTEXT_WORDING_FIELDS.map((field) => [field.key, field]),
);

export function wordingOverride(
  wording: ContextWordingOverrides | undefined,
  key: ContextWordingKey,
): string | undefined {
  const value = wording?.[key];
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

export function templateOf(
  wording: ContextWordingOverrides | undefined,
  key: ContextWordingKey,
): string {
  return wordingOverride(wording, key) ?? FIELD_BY_KEY.get(key)!.defaultTemplate;
}

export function renderWordingLine(
  key: ContextWordingKey,
  values: Record<string, string>,
  wording: ContextWordingOverrides | undefined,
): string {
  return oneLine(
    `${FIELD_BY_KEY.get(key)!.lockedPrefix}${interpolateWording(templateOf(wording, key), values)}`,
  );
}

/** The wording line without its `trigger: ` prefix, for sharing between trigger and waited lines. */
function renderWordingPhrase(
  key: ContextWordingKey,
  values: Record<string, string>,
  wording: ContextWordingOverrides | undefined,
): string {
  const line = renderWordingLine(key, values, wording);
  return line.startsWith("trigger: ") ? line.slice("trigger: ".length) : line;
}

const LETTER_PREVIEW_CHARS = 40;

/** A letter's text on one line, cut to its first 40 code points and marked with `…` when cut. */
export function letterPreview(text: string): string {
  const chars = [...oneLine(text)];
  return chars.length > LETTER_PREVIEW_CHARS
    ? `${chars.slice(0, LETTER_PREVIEW_CHARS).join("")}…`
    : chars.join("");
}

const pad = (value: number): string => String(value).padStart(2, "0");

/** `Nmin ago` under an hour, `Nh ago` under a day, else `Nd ago`. */
export function ageOf(atMs: number, nowMs: number): string {
  const mins = minutesSince(atMs, nowMs);
  if (mins < 60) return `${mins}min ago`;
  const hours = Math.round(mins / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(mins / 1440)}d ago`;
}

/** Local wall-clock `HH:MM`. */
export function clockOf(atMs: number): string {
  const date = new Date(atMs);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Local wall-clock `YYYY-MM-DD HH:MM`, the `time:` line's format without seconds. */
export function localStamp(atMs: number): string {
  const date = new Date(atMs);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function idleClause(item: TriggerItem, nowMs: number): string {
  if (item.idle_elapsed_min == null) return "";
  const waited = item.at != null ? minutesSince(item.at, nowMs) : 0;
  return ` (the user has been idle for ${item.idle_elapsed_min + waited}min)`;
}

function userPhrase(item: TriggerItem, nowMs: number): string {
  const mention = "mention" in item ? item.mention : undefined;
  const addressed =
    mention === "everyone"
      ? " (addressed to everyone)"
      : mention === "character"
        ? " (addressed to the character)"
        : "";
  return `user message${addressed}${idleClause(item, nowMs)}`;
}

function cuePhrase(item: TriggerItem, nowMs: number): string {
  const idle = idleClause(item, nowMs);
  if (!item.cue) return `${item.kind}${idle}`;
  const held = item.duration_s != null ? ` (held for ${item.duration_s}s)` : "";
  return `${item.kind} cue "${oneLine(item.cue.label)}"${held}${idle}`;
}

function screenPhrase(
  item: TriggerItem,
  _nowMs: number,
  wording: ContextWordingOverrides | undefined,
): string {
  const screen = item.screen;
  if (!screen) return "screen";
  if (item.at != null) {
    const app = screen.app ? oneLine(screen.app) : "another app";
    const past =
      screen.transition === "app_switched"
        ? `the user switched to ${app}`
        : `the user's long session in ${app}`;
    return `screen ${screen.transition}; ${past}`;
  }
  const fromApp = screen.from_app ? oneLine(screen.from_app) : "";
  const fromDwellMin = screen.from_dwell_min != null ? String(screen.from_dwell_min) : "";
  const leftClause =
    fromApp && fromDwellMin !== "" ? `left ${fromApp} after ${fromDwellMin}min and ` : "";
  const app = screen.app ? oneLine(screen.app) : "the frontmost app";
  const key: ContextWordingKey =
    screen.transition === "app_switched" ? "screen_app_switched" : "screen_long_session";
  return renderWordingPhrase(
    key,
    {
      left_clause: leftClause,
      from_app: fromApp,
      from_dwell_min: fromDwellMin,
      dwell_min: String(screen.dwell_min),
      app,
    },
    wording,
  );
}

function milestonePhrase(
  item: TriggerItem,
  _nowMs: number,
  wording: ContextWordingOverrides | undefined,
): string {
  const milestone = item.milestone;
  if (!milestone) return "milestone";
  return renderWordingPhrase(
    "milestone",
    {
      name: oneLine(milestone.name),
      local_time: oneLine(milestone.local_time),
    },
    wording,
  );
}

function addressedPhrase(
  item: TriggerItem,
  nowMs: number,
  wording: ContextWordingOverrides | undefined,
): string {
  const addressed = item.addressed;
  if (!addressed) return "addressed";
  const from = oneLine(addressed.from);
  const text = oneLine(addressed.text);
  if (item.at != null) {
    return addressed.user_message !== undefined
      ? `handed over by ${from}: the user said "${oneLine(addressed.user_message)}"; ${from} said "${text}"`
      : `addressed by ${from}: "${text}"`;
  }
  const ageMin = String(minutesSince(addressed.ts, nowMs));
  if (addressed.user_message !== undefined) {
    return renderWordingPhrase(
      "handoff",
      { from, user_message: oneLine(addressed.user_message), text, age_min: ageMin },
      wording,
    );
  }
  return renderWordingPhrase("addressed", { from, text, age_min: ageMin }, wording);
}

function windowLabel(window: { app: string; title: string }): string {
  const app = oneLine(window.app);
  const title = oneLine(window.title);
  if (app && title) return `${quoted(app)} — ${quoted(title)}`;
  const only = app || title;
  return only ? quoted(only) : "";
}

function noticedPhrase(item: TriggerItem): string {
  const noticed = item.noticed;
  if (!noticed) return "noticed";
  const does = noticed.does.trim() === "" ? "" : `; does: ${oneLine(noticed.does)}`;
  const head = `noticed; ${oneLine(noticed.label)}: ${oneLine(noticed.applies)}${does}`;
  if (!noticed.window) return head;
  const earlier = noticed.earlier
    ? `; earlier: ${windowLabel(noticed.earlier)} (${oneLine(noticed.earlier.day)})`
    : "";
  return `${head}; now: ${windowLabel(noticed.window)}${earlier}`;
}

function relationPhrase(
  item: TriggerItem,
  _nowMs: number,
  wording: ContextWordingOverrides | undefined,
): string {
  const relation = item.relation;
  if (!relation) return "relation";
  return renderWordingPhrase(
    "relation",
    { from: relation.from, to: relation.to, direction: relation.direction },
    wording,
  );
}

function focusPhrase(item: TriggerItem): string {
  const focus = item.focus;
  if (!focus) return "focus";
  const how = focus.ended_early ? "ended early" : "finished";
  return `focus ended (planned ${focus.planned_min}min, ${how} after ${focus.elapsed_min}min; a ${focus.break_min}min break started)`;
}

function focusBreakPhrase(item: TriggerItem): string {
  const ended = item.focus_break_ended;
  if (!ended) return "focus";
  return `focus break ended (planned ${ended.planned_min}min)`;
}

const isUrgent = (item: TriggerItem): boolean => item.urgent === true;
const isHeld = (item: TriggerItem): boolean => item.held_until_now === true;

function signalsPhrase(item: TriggerItem, nowMs: number): string {
  const groups: SignalGroup[] = Array.isArray(item.signals) ? item.signals : [];
  const count = groups.reduce((total, group) => total + group.items.length, 0);
  const urgent = isUrgent(item) || groups.some((group) => group.envelope?.delivery === "urgent");
  const held = isHeld(item);
  if (groups.length > 0 && groups.every((group) => group.overflow !== undefined)) {
    const titles = groups.reduce((total, group) => total + 1 + (group.overflow?.more ?? 0), 0);
    const noun = `${titles} title${titles === 1 ? "" : "s"} only`;
    return `signals (${noun}${held ? ", held until now" : ""})${idleClause(item, nowMs)}`;
  }
  const noun = `${count} ${urgent ? "urgent " : ""}signal${count === 1 ? "" : "s"}`;
  return `signals (${noun}${held ? ", held until now" : ""})${idleClause(item, nowMs)}`;
}

function fellPhrase(item: TriggerItem): string {
  if (item.by_user === undefined && item.height_px === undefined && item.landing === undefined) {
    return "fell";
  }
  const actor = item.by_user === false ? "the character fell" : "the user dropped the character";
  const height =
    typeof item.height_px === "number" && Number.isFinite(item.height_px)
      ? ` ${Math.round(item.height_px)}px`
      : "";
  let place = "";
  if (item.landing?.surface === "floor") place = " to the floor";
  else if (item.landing?.surface === "window") {
    const label = item.landing.app
      ? oneLine(item.landing.app)
      : item.landing.window_title
        ? oneLine(item.landing.window_title)
        : "";
    place = label ? ` onto ${label}` : " onto a window";
  }
  return `fell; ${actor}${height}${place}`;
}

const CONTROL_CLAUSES = {
  voice_muted: () => "the user muted the character's voice",
  pace_less: () => "the user lowered the character's proactive pace",
  click_through: () => "the user turned click-through on",
  body_swapped: (value: string) => `the user swapped the character's body to ${value}`,
  speech_stopped: () => "the user stopped the character's speech",
} satisfies Record<ControlReactionKind, (value: string) => string>;

function uiResistedPhrase(item: TriggerItem): string {
  const action = item.ui_resisted ? oneLine(item.ui_resisted.action) : "";
  return action
    ? `menu; the character playfully pushed away the user's click on ${action}`
    : "menu";
}

function uiQuitCancelledPhrase(): string {
  return "menu; the user put the Quit pill back while the character held it";
}

function uiControlPhrase(item: TriggerItem): string {
  const changed = item.ui_control_changed;
  if (!changed) return "control";
  const value = oneLine(changed.value);
  if (value === "") return "control";
  return `control; ${CONTROL_CLAUSES[changed.control](value)}`;
}

function letterThrownAwayPhrase(item: TriggerItem, nowMs: number): string {
  const thrown = item.letter_thrown_away;
  if (!thrown) return "letter";
  const noun = thrown.past ? "the character's past letter" : "the character's letter";
  const read = thrown.read_at === null ? "never read" : "read";
  return `letter; the user threw away ${noun} ${quoted(letterPreview(thrown.text))} (written ${ageOf(thrown.written_at, nowMs)}, ${read})`;
}

function windowKickedPhrase(item: TriggerItem): string {
  return item.window_kicked
    ? "window; the user opened the Settings window, and the character kicked it aside"
    : "window";
}

function familyOf(item: TriggerItem): Tier2TriggerFamily {
  switch (item.kind) {
    case "user":
      return "user_turn";
    case "schedule":
      return "schedule_cue";
    case "proactive":
      if (item.screen) {
        return item.screen.transition === "app_switched"
          ? "screen_app_switched"
          : "screen_long_session";
      }
      return "idle_cue";
    case "touch":
      return "touch";
    case "moved":
      return "moved";
    case "fell":
      return item.by_user === false ? "self_fall_dropped" : "fell";
    case "menu":
      return item.ui_resisted ? "ui_resisted" : "ui_quit_cancelled";
    case "control":
      return "ui_control_changed";
    case "letter":
      return "letter_thrown_away";
    case "window":
      return "window_kicked";
    case "milestone":
      return "first_activity";
    case "signals":
      return isUrgent(item) || isHeld(item) ? "signals_urgent" : "signals_timer_batch";
    case "addressed":
      return "addressed";
    case "relation":
      return "relation_shift";
    case "focus":
      return item.focus_break_ended ? "focus_break_ended" : "focus_ended";
    case "noticed":
      return "noticed";
  }
}

type PhraseFn = (
  item: TriggerItem,
  nowMs: number,
  wording: ContextWordingOverrides | undefined,
) => string;

const PHRASES = {
  user_turn: userPhrase,
  idle_cue: cuePhrase,
  schedule_cue: cuePhrase,
  screen_app_switched: screenPhrase,
  screen_long_session: screenPhrase,
  touch: cuePhrase,
  moved: cuePhrase,
  fell: fellPhrase,
  self_fall_dropped: fellPhrase,
  first_activity: milestonePhrase,
  signals_timer_batch: signalsPhrase,
  signals_thread_reaction: signalsPhrase,
  signals_urgent: signalsPhrase,
  addressed: addressedPhrase,
  relation_shift: relationPhrase,
  focus_ended: focusPhrase,
  focus_break_ended: focusBreakPhrase,
  ui_resisted: uiResistedPhrase,
  ui_quit_cancelled: uiQuitCancelledPhrase,
  ui_control_changed: uiControlPhrase,
  letter_thrown_away: letterThrownAwayPhrase,
  window_kicked: windowKickedPhrase,
  noticed: noticedPhrase,
  noticed_urgent: noticedPhrase,
} satisfies Record<Tier2TriggerFamily, PhraseFn>;

/** The shared event phrase for a trigger or a waited item. */
export function eventPhrase(
  item: TriggerItem,
  nowMs: number,
  wording?: ContextWordingOverrides,
): string {
  return PHRASES[familyOf(item)](item, nowMs, wording);
}

/** The ` (<age>)` suffix on a waited bundle's top trigger line. */
export function triggerAgeSuffix(item: TriggerItem, nowMs: number): string {
  if (item.at == null || item.kind === "user") return "";
  if (nowMs - item.at < 60_000) return "";
  return ` (${ageOf(item.at, nowMs)})`;
}

/** The ` (<age>, at HH:MM local)` suffix on a waited item line. */
export function waitedSuffix(item: WaitedItem, nowMs: number): string {
  return ` (${ageOf(item.at, nowMs)}, at ${clockOf(item.at)} local)`;
}

/** The `reacted:` line naming what Tier 1 or the Quit take realized. */
export function reactedLine(reacted: Reacted | undefined): string | undefined {
  if (!reacted) return undefined;
  const parts: string[] = [];
  const face = reacted.face ? oneLine(reacted.face) : "";
  const motion = reacted.motion ? oneLine(reacted.motion) : "";
  const said = reacted.said ? oneLine(reacted.said) : "";
  if (face) parts.push(`face "${face}"`);
  if (motion) parts.push(`motion "${motion}"`);
  if (said) parts.push(`said "${said}"`);
  return parts.length > 0 ? `reacted: ${parts.join(", ")}` : undefined;
}

/** The human trigger head a raw event name maps to in the `previous turn:` line. */
export function previousTurnHead(eventName: string): string {
  if (eventName === "user.text_submitted" || eventName === "user.voice_segment_ready") {
    return "user message";
  }
  if (eventName.startsWith("time_milestone.")) {
    return `milestone ${oneLine(eventName.slice("time_milestone.".length))}`;
  }
  if (eventName.startsWith("schedule.")) return "schedule cue";
  if (eventName === "proactive.noticed") return "noticed";
  if (eventName === "proactive.screen_app_switched") return "screen app_switched";
  if (eventName === "proactive.screen_long_session") return "screen long_session";
  if (eventName === "proactive.ui_resisted" || eventName === "proactive.ui_quit_cancelled") {
    return "menu";
  }
  if (eventName === "proactive.ui_control_changed") return "control";
  if (eventName === "proactive.letter_thrown_away") return "letter";
  if (eventName === "proactive.window_kicked") return "window";
  if (
    eventName === "proactive.head_pat" ||
    eventName === "proactive.tap_bored" ||
    eventName.startsWith("proactive.touch_")
  ) {
    return "touch";
  }
  // Exact gesture names; a previous turn keeps no source to tell a timer cue id apart.
  if (
    eventName === "proactive.window_sit" ||
    eventName === "proactive.peek" ||
    eventName === "proactive.drag_held"
  ) {
    return "moved";
  }
  if (eventName === "proactive.dropped") return "fell";
  if (eventName.startsWith("signals.")) return "signals";
  if (eventName.startsWith("addressed.")) return "addressed";
  if (eventName.startsWith("relation.")) return "relation";
  if (eventName.startsWith("focus.")) return "focus";
  if (eventName.startsWith("proactive.")) return "proactive cue";
  if (isBackendLine(eventName)) return "backend";
  return oneLine(eventName);
}
