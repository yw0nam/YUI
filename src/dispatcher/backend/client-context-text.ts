/**
 * Renders a ClientContext into the compact `key: value` plain-line prompt block sent to the
 * backend. The block is prose for the model inside the user message. A backend integration in
 * this repository reads the word after `trigger:` on the headline and the whole
 * `trigger: user message` line with its idle clause, so those shapes stay stable.
 */

import type {
  AwayKind,
  ClientContext,
  Posture,
  StateBody,
  StateCore,
  TriggerMeta,
  TurnEnded,
} from "../../contract";
import { poseHolds } from "../../contract";
import { oneLine, stripContextTags } from "../../io/chat/one-line";
import { renderGuideBlock } from "../../io/guide/guide-docs";
import {
  CONTEXT_WORDING_FIELDS,
  type ContextWordingField,
  type ContextWordingKey,
  type ContextWordingOverrides,
} from "../../settings/backend/context-wording-settings";
import { interpolateWording } from "./context-wording";

const FIELD_BY_KEY = new Map<ContextWordingKey, ContextWordingField>(
  CONTEXT_WORDING_FIELDS.map((field) => [field.key, field]),
);

function wordingOverride(
  wording: ContextWordingOverrides | undefined,
  key: ContextWordingKey,
): string | undefined {
  const value = wording?.[key];
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function templateOf(wording: ContextWordingOverrides | undefined, key: ContextWordingKey): string {
  return wordingOverride(wording, key) ?? FIELD_BY_KEY.get(key)!.defaultTemplate;
}

function renderWordingLine(
  key: ContextWordingKey,
  values: Record<string, string>,
  wording: ContextWordingOverrides | undefined,
): string {
  return oneLine(
    `${FIELD_BY_KEY.get(key)!.lockedPrefix}${interpolateWording(templateOf(wording, key), values)}`,
  );
}

/** `max(0, round((nowMs - sinceMs) / 60000))` — never negative, rendered as a bare integer. */
function minutesSince(sinceMs: number, nowMs: number): number {
  return Math.max(0, Math.round((nowMs - sinceMs) / 60_000));
}

function renderFrontmost(
  frontmost: ClientContext["env"]["frontmost"],
  nowMs: number,
): string | undefined {
  if (!frontmost) return undefined;
  const mins = minutesSince(frontmost.since, nowMs);
  if (frontmost.app) {
    const title =
      frontmost.window_title && frontmost.window_title !== frontmost.app
        ? ` — "${oneLine(frontmost.window_title)}"`
        : "";
    return `frontmost: ${oneLine(frontmost.app)}${title} (for ${mins}min)`;
  }
  if (frontmost.window_title) {
    return `frontmost: ${oneLine(frontmost.window_title)} (for ${mins}min)`;
  }
  return undefined;
}

function renderDoNotDisturb(
  dnd: ClientContext["do_not_disturb"],
  nowMs: number,
  wording: ContextWordingOverrides | undefined,
): string | undefined {
  if (!dnd) return undefined;
  const age = dnd.since === undefined ? "" : ` (for ${minutesSince(dnd.since, nowMs)}min)`;
  const endsLocal = dnd.ends_local ? oneLine(dnd.ends_local) : "";
  const ends = (subject: string) => (endsLocal ? `; ${subject} ends at ${endsLocal} local` : "");
  if (dnd.kind === "off_span") {
    return renderWordingLine("dnd_off_span", { ends: ends("it"), ends_local: endsLocal }, wording);
  }
  if (dnd.kind === "focus") {
    return renderWordingLine(
      "dnd_focus",
      { age, ends: ends("it"), ends_local: endsLocal },
      wording,
    );
  }
  return renderWordingLine(
    "dnd_rest",
    { age, ends: ends("the rest"), ends_local: endsLocal },
    wording,
  );
}

function renderScreenshot(
  screenshot: ClientContext["screenshot"],
  wording: ContextWordingOverrides | undefined,
): string | undefined {
  if (!screenshot?.enabled) return undefined;
  const source = screenshot.source;
  const blockedText = screenshot.blocked
    ? oneLine(interpolateWording(templateOf(wording, "screenshot_blocked"), {}))
    : "";
  const blocked = blockedText ? ` ${blockedText}` : "";
  if (source.kind === "monitor") {
    const label = source.label ? ` (${oneLine(source.label)})` : "";
    return `screenshot source: monitor ${source.index}${label}${blocked}`;
  }
  if (source.kind === "browser_tab") {
    const url = source.url ? ` (${oneLine(source.url)})` : "";
    return `screenshot source: browser_tab ${oneLine(source.browser)} — "${oneLine(source.tab_title)}"${url}${blocked}`;
  }
  return `screenshot source: window ${oneLine(source.app)} — "${oneLine(source.window_title)}"${blocked}`;
}

/** The body state word for every posture state; sitting and peeking add their edge below. */
const POSTURE_WORDING = {
  standing: "standing",
  sitting: "sitting",
  peeking: "peeking",
  dragging: "dragging",
  walking: "walking",
  climbing: "climbing",
  falling: "falling",
} satisfies Record<Posture["state"], string>;

const AWAY_WORDING = {
  stepped_aside: ", stepped aside",
  presenting: ", in a presentation",
  screen_locked: ", screen locked",
} satisfies Record<NonNullable<AwayKind>, string>;

function perchLabel(perched: Posture["perched_on"]): string {
  const label = perched?.app ?? perched?.window_title;
  return label ? ` of ${oneLine(label)}` : "";
}

function postureWording(body: StateBody): string {
  const posture = body.posture;
  if (body.place === "settings_stage") return `${posture.state} on the Settings stage`;
  const perched = posture.perched_on;
  const side = perched?.edge === "left" || perched?.edge === "right" ? perched.edge : null;
  if (posture.state === "sitting") {
    const host = perched?.app ?? perched?.window_title;
    const edge = perched?.edge ?? (host !== undefined ? "top" : null);
    if (edge === null) return POSTURE_WORDING.sitting;
    return `${POSTURE_WORDING.sitting} on the ${edge} edge${perched ? perchLabel(perched) : ""}`;
  }
  if (posture.state === "peeking") {
    if (side) return `${POSTURE_WORDING.peeking} from the ${side} edge${perchLabel(perched)}`;
    const label = perched?.app ?? perched?.window_title;
    return `${POSTURE_WORDING.peeking}${label ? ` on ${oneLine(label)}` : ""}`;
  }
  const label = perched?.app ?? perched?.window_title;
  return `${POSTURE_WORDING[posture.state]}${label ? ` on ${oneLine(label)}` : ""}`;
}

function renderBody(bodyState: ClientContext["body_state"], nowMs: number): string | undefined {
  if (!bodyState) return undefined;
  const holding = bodyState.holding === "quit_pill" ? ", holding the Quit pill" : "";
  const away = bodyState.away ? AWAY_WORDING[bodyState.away] : "";
  const mins = minutesSince(bodyState.since, nowMs);
  const holds = poseHolds(bodyState.posture)
    ? "; the pose holds: a cue's emotion_id plays, its motion_id is dropped"
    : "";
  return `body: ${postureWording(bodyState)}${holding}${away} (for ${mins}min)${holds}`;
}

function renderOutput(output: ClientContext["output"]): string | undefined {
  if (!output) return undefined;
  const parts: string[] = [];
  if (output.voice === "off") parts.push("voice off");
  else if (output.voice === "unreachable") parts.push("voice unreachable");
  if (output.bubble === "voice_only") parts.push("bubble voice only");
  return parts.length > 0 ? `output: ${parts.join(", ")}` : undefined;
}

/** `Nmin ago` under an hour, `Nh ago` under a day, else `Nd ago`. */
function ageOf(atMs: number, nowMs: number): string {
  const mins = minutesSince(atMs, nowMs);
  if (mins < 60) return `${mins}min ago`;
  const hours = Math.round(mins / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(mins / 1440)}d ago`;
}

const pad = (value: number): string => String(value).padStart(2, "0");

/** Local wall-clock `YYYY-MM-DD HH:MM`, the `time:` line's format without seconds. */
function localStamp(atMs: number): string {
  const date = new Date(atMs);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Local wall-clock `HH:MM`. */
function clockOf(atMs: number): string {
  const date = new Date(atMs);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `last together:` only on the day's first activity, and only when a presence was recorded before it. */
function lastTogetherOf(
  m: NonNullable<TriggerMeta["milestone"]>,
  nowMs: number,
): string | undefined {
  if (m.name !== "first_activity" || m.last_together == null) return undefined;
  return `last together: ${localStamp(m.last_together)} (${ageOf(m.last_together, nowMs)})`;
}

function renderRelations(relations: ClientContext["relations"], nowMs: number): string[] {
  return (relations ?? []).map(({ target, attitude, delta, why, at, note }) => {
    const summary = note ? `, "${oneLine(note)}"` : "";
    const last = why
      ? ` (last change ${delta > 0 ? "+" : ""}${delta}, ${ageOf(at, nowMs)}: "${oneLine(why)}")`
      : "";
    return `relation: toward ${oneLine(target)} ${attitude}${summary}${last}`;
  });
}

/** The Mood line, and the user's mood direction under it only when they wrote one. */
function renderMood(
  mood: ClientContext["mood"],
  nowMs: number,
  wording: ContextWordingOverrides | undefined,
): string[] {
  if (!mood) return [];
  const lines = [
    `mood: ${mood.emotion_id} (${mood.intensity}, for ${minutesSince(mood.updated_at, nowMs)}min) — "${oneLine(mood.reason)}"`,
  ];
  if (wordingOverride(wording, "mood_direction")) {
    lines.push(renderWordingLine("mood_direction", {}, wording));
  }
  return lines;
}

/** The calendar day count and the first date. */
function renderTogether(together: ClientContext["together"]): string | undefined {
  if (!together) return undefined;
  return `together: day ${together.day}, since ${together.first_met_on}`;
}

function renderOpenCharacters(names: ClientContext["open_characters"]): string | undefined {
  if (!names || names.length === 0) return undefined;
  return `open characters: ${names.map((name) => `"${oneLine(name)}"`).join(", ")}`;
}

function renderThreadsWaiting(threads: ClientContext["threads_waiting"]): string | undefined {
  if (!threads || threads.total <= 0) return undefined;
  const groups = threads.by_source.map((group) => `${oneLine(group.source)} ${group.count}`);
  return `threads: ${threads.total} waiting (${groups.join(", ")})`;
}

function renderThreadsAttached(threads: ClientContext["threads_attached"]): string[] {
  if (!threads?.length) return [];
  const rows = threads.map((t) => `  ${[t.id, t.source, t.title].map(oneLine).join(" | ")}`);
  return ["threads attached:", ...rows];
}

function renderFilesAttached(files: ClientContext["files_attached"]): string[] {
  if (!files?.length) return [];
  // The path stays a JSON string literal so spaces survive; `<` is escaped so no tag can open.
  const rows = files.map(
    (f) => `  ${f.kind} | ${JSON.stringify(f.path).replaceAll("<", "\\u003c")}`,
  );
  return ["files attached:", ...rows];
}

function renderToolSwitches(switches: ClientContext["tool_switches"]): string | undefined {
  if (!switches || switches.length === 0) return undefined;
  const entries = switches.map((entry) => `${oneLine(entry.id)}=${entry.on ? "on" : "off"}`);
  return `tool switches: ${entries.join(", ")}`;
}

const PREVIOUS_ENDED: Record<TurnEnded, string> = {
  complete: "finished speaking",
  interrupted: "was cut off mid-speech",
  failed: "failed before speaking",
};

function renderPrevious(previous: ClientContext["previous"], nowMs: number): string | undefined {
  if (!previous) return undefined;
  const parts = [
    previous.spoken ? `already spoken: "${oneLine(previous.spoken)}"` : "",
    previous.unspoken ? `never spoken: "${oneLine(previous.unspoken)}"` : "",
  ].filter(Boolean);
  const heard = parts.map((part) => `, ${part}`).join("");
  // The event bus's own name for the turn, which the trigger headline rewords.
  return `previous turn: the reply to ${oneLine(previous.event_name)} ${PREVIOUS_ENDED[previous.ended]} (${minutesSince(previous.ts, nowMs)}min ago)${heard}`;
}

function renderOverheard(overheard: ClientContext["overheard"], nowMs: number): string[] {
  return (overheard ?? []).flatMap(({ name, entries }) => {
    const speaker = oneLine(name);
    const last = entries.at(-1);
    if (!last) return [];
    const count = entries.length;
    const header = `overheard: ${speaker} ↔ user, ${count} line${count === 1 ? "" : "s"} (${minutesSince(last.ts, nowMs)}min ago)`;
    return [
      header,
      ...entries.map((e) => `  ${e.role === "user" ? "user" : speaker}: "${oneLine(e.text)}"`),
    ];
  });
}

function screenHeadline(
  s: NonNullable<TriggerMeta["screen"]>,
  wording: ContextWordingOverrides | undefined,
): string {
  const key: ContextWordingKey =
    s.transition === "app_switched" ? "screen_app_switched" : "screen_long_session";
  const fromApp = s.from_app ? oneLine(s.from_app) : "";
  const fromDwellMin = s.from_dwell_min != null ? String(s.from_dwell_min) : "";
  const leftClause =
    fromApp && fromDwellMin !== "" ? `left ${fromApp} after ${fromDwellMin}min and ` : "";
  const app = s.app ? oneLine(s.app) : "";
  return renderWordingLine(
    key,
    {
      left_clause: leftClause,
      from_app: fromApp,
      from_dwell_min: fromDwellMin,
      dwell_min: String(s.dwell_min),
      app,
    },
    wording,
  );
}

/** A waited screen reaction is a past event: the dwell it measured at fire time does not hold after the wait. */
function screenPastBody(s: NonNullable<TriggerMeta["screen"]>): string {
  const app = s.app ? oneLine(s.app) : "another app";
  return s.transition === "app_switched"
    ? `the user switched to ${app}`
    : `the user's long session in ${app}`;
}

function cueBody(kind: TriggerMeta["kind"], cue: NonNullable<TriggerMeta["cue"]>): string {
  return `${kind} cue "${oneLine(cue.label)}"`;
}

function renderCueNote(context: string, wording: ContextWordingOverrides | undefined): string {
  return renderWordingLine("cue_note", { context: oneLine(context) }, wording);
}

function milestoneBody(m: NonNullable<TriggerMeta["milestone"]>): string {
  return `milestone ${oneLine(m.name)}`;
}

function addressedHeadline(
  a: NonNullable<TriggerMeta["addressed"]>,
  nowMs: number,
  wording: ContextWordingOverrides | undefined,
): string {
  const from = oneLine(a.from);
  const text = oneLine(a.text);
  const ageMin = String(minutesSince(a.ts, nowMs));
  if (a.user_message !== undefined) {
    return renderWordingLine(
      "handoff",
      { from, user_message: oneLine(a.user_message), text, age_min: ageMin },
      wording,
    );
  }
  return renderWordingLine("addressed", { from, text, age_min: ageMin }, wording);
}

function relationBody(r: NonNullable<TriggerMeta["relation"]>): string {
  return `relation toward the user went from ${r.from} to ${r.to} (${r.direction})`;
}

function focusBody(f: NonNullable<TriggerMeta["focus"]>): string {
  return f.ended_early
    ? `focus ended (planned ${f.planned_min}min, ended early after ${f.elapsed_min}min)`
    : `focus ended (planned ${f.planned_min}min, finished after ${f.elapsed_min}min)`;
}

/** The exchange fact an addressed turn carries: the used budget, the max, and that silence ends it. */
function exchangeLine(e: { used: number; max: number }): string {
  return `exchange: the character has answered other characters ${e.used} time${e.used === 1 ? "" : "s"} since the user last spoke, at most ${e.max}; a reply without address_character ends the exchange`;
}

/** The reply as the subject of a past-event line. */
function addressedPastBody(a: NonNullable<TriggerMeta["addressed"]>): string {
  return a.user_message !== undefined
    ? `the reply from ${oneLine(a.from)} after the user said "${oneLine(a.user_message)}"`
    : `the reply from ${oneLine(a.from)}`;
}

/** An idle cue's idle minutes at send: the gap it saw at fire plus its wait. */
function idleClauseOf(baseMin: number | undefined, atMs: number, nowMs: number): string {
  if (baseMin == null) return "";
  return `; the user has been idle for ${baseMin + minutesSince(atMs, nowMs)}min`;
}

function introOf(count: number, wording: ContextWordingOverrides | undefined): string {
  return count === 1
    ? renderWordingLine("waited_intro_one", {}, wording)
    : renderWordingLine("waited_intro", { count: String(count) }, wording);
}

function waitedLines(
  item: NonNullable<TriggerMeta["waited"]>[number],
  nowMs: number,
  wording: ContextWordingOverrides | undefined,
): string[] {
  const age = ageOf(item.at, nowMs);
  const clock = `${clockOf(item.at)} local`;
  if (item.screen) {
    const past =
      item.screen.transition === "app_switched"
        ? `${screenPastBody(item.screen)} ${age}`
        : `${screenPastBody(item.screen)} came up ${age}`;
    return [`waited: ${past}, at ${clock}`];
  }
  if (item.cue) {
    return [
      `waited: ${cueBody(item.kind, item.cue)} came up ${age}, at ${clock}${idleClauseOf(item.idle_elapsed_min, item.at, nowMs)}`,
      ...(item.cue.context ? [renderCueNote(item.cue.context, wording)] : []),
    ];
  }
  if (item.milestone) {
    const lastTogether = lastTogetherOf(item.milestone, nowMs);
    return [
      `waited: ${milestoneBody(item.milestone)} came up ${age}, at ${clock}`,
      ...(lastTogether ? [lastTogether] : []),
    ];
  }
  if (item.addressed) {
    return [
      `waited: ${addressedPastBody(item.addressed)} came up ${age}, at ${clock}: "${oneLine(item.addressed.text)}"`,
    ];
  }
  if (item.relation) {
    return [`waited: ${relationBody(item.relation)} came up ${age}, at ${clock}`];
  }
  if (item.ui_resisted) {
    const action = oneLine(item.ui_resisted.action);
    if (action) {
      return [
        `waited: ui resisted; the character playfully pushed away ${action} came up ${age}, at ${clock}`,
      ];
    }
  }
  if (item.ui_quit_cancelled) {
    return [
      `waited: ui quit cancelled; the user chose to stay while the character held the Quit button came up ${age}, at ${clock}`,
    ];
  }
  if (item.ui_control_changed) {
    const control = oneLine(item.ui_control_changed.control);
    const value = oneLine(item.ui_control_changed.value);
    if (control && value) {
      return [
        `waited: ui control changed; the user changed ${control} to ${value} came up ${age}, at ${clock}`,
      ];
    }
  }
  return [`waited: ${item.kind} came up ${age}, at ${clock}`];
}

function renderTrigger(
  clientContext: ClientContext,
  nowMs: number,
  wording: ContextWordingOverrides | undefined,
): string[] {
  const trigger = clientContext.trigger;
  const lines: string[] = [];
  const idleMin =
    trigger.idle_elapsed_min == null
      ? undefined
      : trigger.at != null
        ? trigger.idle_elapsed_min + minutesSince(trigger.at, nowMs)
        : trigger.idle_elapsed_min;
  const idleClause = idleMin != null ? ` (the user has been idle for ${idleMin}min)` : "";
  // A bundle's top member carries its own wait once it lasted a minute; an addressed headline already carries an age.
  const waitedAge =
    trigger.at != null &&
    trigger.kind !== "user" &&
    trigger.kind !== "addressed" &&
    nowMs - trigger.at >= 60_000
      ? ` (${ageOf(trigger.at, nowMs)})`
      : "";
  const uiResistedAction = trigger.ui_resisted ? oneLine(trigger.ui_resisted.action) : "";
  const uiControl = trigger.ui_control_changed ? oneLine(trigger.ui_control_changed.control) : "";
  const uiValue = trigger.ui_control_changed ? oneLine(trigger.ui_control_changed.value) : "";

  if (trigger.screen) {
    lines.push(
      trigger.at != null
        ? `trigger: screen ${trigger.screen.transition}; ${screenPastBody(trigger.screen)}${waitedAge}`
        : screenHeadline(trigger.screen, wording),
    );
  } else if (trigger.cue) {
    lines.push(`trigger: ${cueBody(trigger.kind, trigger.cue)}${idleClause}${waitedAge}`);
    if (trigger.cue.context) {
      lines.push(renderCueNote(trigger.cue.context, wording));
    }
  } else if (trigger.milestone) {
    lines.push(
      `${renderWordingLine(
        "milestone",
        {
          name: oneLine(trigger.milestone.name),
          local_time: oneLine(trigger.milestone.local_time),
        },
        wording,
      )}${waitedAge}`,
    );
    lines.push(...CORE_LINES.last_together(clientContext, nowMs, wording));
  } else if (trigger.addressed) {
    lines.push(addressedHeadline(trigger.addressed, nowMs, wording));
    if (trigger.addressed.exchange) lines.push(exchangeLine(trigger.addressed.exchange));
  } else if (trigger.relation) {
    lines.push(
      `${renderWordingLine(
        "relation",
        {
          from: trigger.relation.from,
          to: trigger.relation.to,
          direction: trigger.relation.direction,
        },
        wording,
      )}${waitedAge}`,
    );
  } else if (trigger.focus) {
    lines.push(`trigger: ${focusBody(trigger.focus)}${waitedAge}`);
  } else if (uiResistedAction) {
    lines.push(
      `trigger: ui resisted; the character playfully pushed away ${uiResistedAction}${waitedAge}`,
    );
  } else if (trigger.ui_quit_cancelled) {
    lines.push(
      `trigger: ui quit cancelled; the user chose to stay while the character held the Quit button${waitedAge}`,
    );
  } else if (uiControl && uiValue) {
    lines.push(
      `trigger: ui control changed; the user changed ${uiControl} to ${uiValue}${waitedAge}`,
    );
  } else if (trigger.kind === "user") {
    const addressed =
      trigger.mention === "everyone"
        ? " (addressed to everyone)"
        : trigger.mention === "character"
          ? " (addressed to the character)"
          : "";
    lines.push(`trigger: user message${addressed}${idleClause}`);
  } else if (trigger.kind === "signals") {
    const count = trigger.signals?.reduce((total, group) => total + group.items.length, 0) ?? 0;
    lines.push(`trigger: signals (${count} signal${count === 1 ? "" : "s"})${idleClause}`);
  } else {
    // Fallback: kind without a matching structured field (e.g. a bare idle proactive turn
    // without a configured cue).
    lines.push(`trigger: ${trigger.kind}${idleClause}${waitedAge}`);
  }

  const waited = trigger.waited ?? [];
  if (waited.length > 0) {
    lines.push(introOf(waited.length + (trigger.kind === "user" ? 0 : 1), wording));
    for (const item of waited) lines.push(...waitedLines(item, nowMs, wording));
  }

  if (trigger.signals) {
    for (const group of trigger.signals) {
      const envelope = group.envelope;
      const prefix = `signal [${oneLine(envelope.source)}/${oneLine(envelope.event_type)} @${clockOf(envelope.occurred_at)} local, ${ageOf(envelope.occurred_at, nowMs)}, id ${oneLine(envelope.event_id)}]:`;
      if (group.items.length === 0) {
        lines.push(`${prefix} (no payload)`);
      } else {
        for (const item of group.items) lines.push(`${prefix} ${oneLine(JSON.stringify(item))}`);
      }
    }
  }

  return lines;
}

/** The Skill command's block: what the user ran, then its body with the typed text as its arguments. */
function renderSkill(skill: ClientContext["skill"]): string | undefined {
  if (!skill) return undefined;
  const body = skill.body.includes("$ARGUMENTS")
    ? skill.body.replaceAll("$ARGUMENTS", () => skill.args)
    : skill.args
      ? `${skill.body}\n\nARGUMENTS: ${skill.args}`
      : skill.body;
  return stripContextTags(
    `skill:\nThe user ran the ${oneLine(skill.name)} skill. Follow it.\n${body}`,
  );
}

type CoreLine = (
  clientContext: ClientContext,
  nowMs: number,
  wording?: ContextWordingOverrides,
) => string[];

/** Every StateCore key Push renders, so a new core fact cannot be silently left out of the prompt block. */
const CORE_LINES: Record<keyof StateCore, CoreLine> = {
  time: (cc) => [`time: ${cc.env.timestamp} (${cc.env.timezone})`],
  timezone: () => [],
  frontmost: (cc, nowMs) => {
    const line = renderFrontmost(cc.env.frontmost, nowMs);
    return line ? [line] : [];
  },
  do_not_disturb: (cc, nowMs, wording) => {
    const line = renderDoNotDisturb(cc.do_not_disturb, nowMs, wording);
    return line ? [line] : [];
  },
  body: (cc, nowMs) => {
    const line = renderBody(cc.body_state, nowMs);
    return line ? [line] : [];
  },
  output: (cc) => {
    const line = renderOutput(cc.output);
    return line ? [line] : [];
  },
  relations: (cc, nowMs) => renderRelations(cc.relations, nowMs),
  mood: (cc, nowMs, wording) => renderMood(cc.mood, nowMs, wording),
  together: (cc) => {
    const line = renderTogether(cc.together);
    return line ? [line] : [];
  },
  last_together: (cc, nowMs) => {
    const milestone = cc.trigger.milestone;
    const line = milestone ? lastTogetherOf(milestone, nowMs) : undefined;
    return line ? [line] : [];
  },
  characters: (cc) => {
    const line = renderOpenCharacters(cc.open_characters);
    return line ? [line] : [];
  },
} satisfies Record<keyof StateCore, CoreLine>;

export function renderClientContext(
  clientContext: ClientContext,
  nowMs: number,
  wording?: ContextWordingOverrides,
): string {
  const lines: string[] = [];
  lines.push(...CORE_LINES.time(clientContext, nowMs, wording));
  lines.push(...CORE_LINES.frontmost(clientContext, nowMs, wording));
  lines.push(...CORE_LINES.do_not_disturb(clientContext, nowMs, wording));

  const screenshot = renderScreenshot(clientContext.screenshot, wording);
  if (screenshot) lines.push(screenshot);

  lines.push(...CORE_LINES.body(clientContext, nowMs, wording));
  lines.push(...CORE_LINES.output(clientContext, nowMs, wording));
  lines.push(...CORE_LINES.relations(clientContext, nowMs, wording));
  lines.push(...CORE_LINES.mood(clientContext, nowMs, wording));
  lines.push(...CORE_LINES.together(clientContext, nowMs, wording));
  lines.push(...CORE_LINES.characters(clientContext, nowMs, wording));

  const threads = renderThreadsWaiting(clientContext.threads_waiting);
  if (threads) lines.push(threads);

  lines.push(...renderThreadsAttached(clientContext.threads_attached));
  lines.push(...renderFilesAttached(clientContext.files_attached));

  const tools = renderToolSwitches(clientContext.tool_switches);
  if (tools) lines.push(tools);

  const previous = renderPrevious(clientContext.previous, nowMs);
  if (previous) lines.push(previous);

  lines.push(...renderOverheard(clientContext.overheard, nowMs));

  lines.push(...renderTrigger(clientContext, nowMs, wording));

  if (clientContext.trigger.guide) lines.push(renderGuideBlock(clientContext.trigger.guide));

  const skill = renderSkill(clientContext.skill);
  if (skill) lines.push(skill);

  return lines.join("\n");
}
