/**
 * Renders a ClientContext into the compact `key: value` plain-line prompt block sent to the
 * backend. The block is prose for the model inside the user message. A backend integration in
 * this repository reads the word after `trigger:` on the headline and the whole
 * `trigger: user message` line with its idle clause, so those shapes stay stable.
 */

import type {
  AwayKind,
  ClientContext,
  Holding,
  Posture,
  SignalGroup,
  StateBody,
  StateCore,
  TriggerMeta,
  TurnEnded,
} from "../../contract";
import { poseHolds } from "../../contract";
import { oneLine, quoted, stripContextTags } from "../../io/chat/one-line";
import { renderGuideBlock } from "../../io/guide/guide-docs";
import type { ContextWordingOverrides } from "../../settings/backend/context-wording-settings";
import { isRequestedReminder } from "../core/requested-reminder";
import { interpolateWording } from "./context-wording";
import { minutesSince } from "./state-snapshot";
import {
  ageOf,
  clockOf,
  eventPhrase,
  letterPreview,
  localStamp,
  previousTurnHead,
  reactedLine,
  renderWordingLine,
  templateOf,
  triggerAgeSuffix,
  waitedSuffix,
  wordingOverride,
} from "./trigger-phrase";

function renderFrontmost(
  frontmost: ClientContext["env"]["frontmost"],
  nowMs: number,
): string | undefined {
  if (!frontmost) return undefined;
  const mins = minutesSince(frontmost.since, nowMs);
  if (frontmost.app) {
    const title =
      frontmost.window_title && frontmost.window_title !== frontmost.app
        ? ` — ${quoted(frontmost.window_title)}`
        : "";
    return `frontmost: ${oneLine(frontmost.app)}${title} (for ${mins}min)`;
  }
  if (frontmost.window_title) {
    return `frontmost: ${oneLine(frontmost.window_title)} (for ${mins}min)`;
  }
  return undefined;
}

const REPLIES_CLAUSES = {
  written: "; the character's replies are written, not spoken",
  spoken: "; the character's replies are spoken",
} as const;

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
    const items = dnd.waiting === 1 ? "1 item waits" : `${dnd.waiting} items wait`;
    return renderWordingLine(
      "dnd_focus",
      {
        age,
        ends: ends("it"),
        ends_local: endsLocal,
        replies: dnd.replies ? REPLIES_CLAUSES[dnd.replies] : "",
        waiting: dnd.waiting ? `; ${items} in yui.waiting` : "",
      },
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
  const blockedText =
    screenshot.not_attached === "screen_recording_denied"
      ? oneLine(interpolateWording(templateOf(wording, "screenshot_blocked"), {}))
      : "";
  const suffix =
    screenshot.not_attached === "screen_recording_denied"
      ? blockedText
        ? ` ${blockedText}`
        : ""
      : screenshot.not_attached
        ? ` (not attached: ${screenshot.not_attached})`
        : "";
  if (source.kind === "monitor") {
    const label = source.label ? ` (${oneLine(source.label)})` : "";
    return `screenshot source: monitor ${source.index}${label}${suffix}`;
  }
  if (!screenshot.not_attached && screenshot.window) {
    const app = oneLine(screenshot.window.app);
    const title = screenshot.window.title ? oneLine(screenshot.window.title) : "";
    return title && title !== app
      ? `screenshot source: front_window ${app} — ${quoted(title)}`
      : `screenshot source: front_window ${app}`;
  }
  return `screenshot source: front_window${suffix}`;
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

const HOLDING_WORDING = {
  quit_pill: ", holding the Quit pill",
  notepad: ", holding a notepad",
} satisfies Record<NonNullable<Holding>, string>;

const AWAY_WORDING = {
  stepped_aside: ", stepped aside",
  presenting: ", in a presentation",
  screen_locked: ", screen locked",
} satisfies Record<NonNullable<AwayKind>, string>;

const WINDOW_PUSH_VERB = {
  push: "pushed",
  kick: "kicked",
} satisfies Record<NonNullable<StateBody["window_push"]>["action"], string>;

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
    if (posture.seat === "armchair") return `${POSTURE_WORDING.sitting} in an armchair`;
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

function renderBody(bodyState: ClientContext["body_state"]): string | undefined {
  if (!bodyState) return undefined;
  const mouth = bodyState.mouth === "taped" ? ", mouth taped" : "";
  const holding = bodyState.holding ? HOLDING_WORDING[bodyState.holding] : "";
  const away = bodyState.away ? AWAY_WORDING[bodyState.away] : "";
  const { doze, window_push } = bodyState;
  // A turn wakes her, so a doze it finds running reads as over.
  const woke = doze ? `, woke ${doze.woke_min_ago ?? 0}min ago from a ${doze.for_min}min doze` : "";
  const pushed = window_push
    ? `, ${WINDOW_PUSH_VERB[window_push.action]} the ${oneLine(window_push.window)} window aside ${window_push.ago_min}min ago`
    : "";
  const holds = poseHolds(bodyState.posture)
    ? "; the pose holds: a cue's emotion_id plays, its motion_id is dropped"
    : "";
  // The tape, doze and window push follow the duration, which is the posture's: before it, a model read the minutes as the tape's.
  return `body: ${postureWording(bodyState)}${holding}${away} (for ${bodyState.for_min}min)${mouth}${woke}${pushed}${holds}`;
}

function renderOutput(output: ClientContext["output"]): string | undefined {
  if (!output) return undefined;
  const parts: string[] = [];
  if (output.voice === "off") parts.push("voice off");
  else if (output.voice === "unreachable") parts.push("voice unreachable");
  if (output.bubble === "voice_only") parts.push("bubble voice only");
  return parts.length > 0 ? `output: ${parts.join(", ")}` : undefined;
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

/** One line per open letter, newest first. */
function renderLetters(letters: ClientContext["letters"], nowMs: number): string[] {
  return (letters ?? []).map((letter) => {
    const read = letter.read_at === null ? "unread" : `read ${ageOf(letter.read_at, nowMs)}`;
    return `letter: ${quoted(letterPreview(letter.text))} (written ${ageOf(letter.written_at, nowMs)}, ${read})`;
  });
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
  return `previous turn: the reply to ${previousTurnHead(previous.event_name)} ${PREVIOUS_ENDED[previous.ended]} (${minutesSince(previous.ts, nowMs)}min ago)${heard}`;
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

function renderCueNote(context: string, wording: ContextWordingOverrides | undefined): string {
  return renderWordingLine("cue_note", { context: oneLine(context) }, wording);
}

/** The exchange fact an addressed turn carries: the used budget and the max. */
function exchangeLine(e: { used: number; max: number }): string {
  return `exchange: the character has answered other characters ${e.used} time${e.used === 1 ? "" : "s"} since the user last spoke, at most ${e.max}`;
}

function introOf(count: number, wording: ContextWordingOverrides | undefined): string {
  return count === 1
    ? renderWordingLine("waited_intro_one", {}, wording)
    : renderWordingLine("waited_intro", { count: String(count) }, wording);
}

/** The short list of overflowed groups: source and title, and the left-off count it is given. */
function overflowLine(groups: readonly SignalGroup[]): string | undefined {
  const overflow = groups.filter((group) => group.overflow !== undefined);
  if (overflow.length === 0) return undefined;
  const more = overflow.reduce((total, group) => total + (group.overflow?.more ?? 0), 0);
  const total = overflow.length + more;
  const titles = overflow.map(({ envelope }) => {
    const source = oneLine(envelope.source);
    const title = oneLine(envelope.label ?? envelope.event_type);
    return `${source} — "${title}"`;
  });
  const tail = more > 0 ? `; and ${more} more` : "";
  return `signals without items (${total}): ${titles.join("; ")}${tail}`;
}

function waitedLines(
  item: NonNullable<TriggerMeta["waited"]>[number],
  nowMs: number,
  wording: ContextWordingOverrides | undefined,
): string[] {
  const lines = [`waited: ${eventPhrase(item, nowMs, wording)}${waitedSuffix(item, nowMs)}`];
  const reacted = reactedLine(item.reacted);
  if (reacted) lines.push(reacted);
  if (item.cue?.context) lines.push(renderCueNote(item.cue.context, wording));
  if (item.milestone) {
    const lastTogether = lastTogetherOf(item.milestone, nowMs);
    if (lastTogether) lines.push(lastTogether);
  }
  return lines;
}

function renderTrigger(
  clientContext: ClientContext,
  nowMs: number,
  wording: ContextWordingOverrides | undefined,
): string[] {
  const trigger = clientContext.trigger;
  const lines: string[] = [
    `trigger: ${eventPhrase(trigger, nowMs, wording)}${triggerAgeSuffix(trigger, nowMs)}`,
  ];
  const reacted = reactedLine(trigger.reacted);
  if (reacted) lines.push(reacted);
  if (trigger.cue?.context) lines.push(renderCueNote(trigger.cue.context, wording));
  lines.push(...CORE_LINES.last_together(clientContext, nowMs, wording));
  if (trigger.addressed?.exchange) lines.push(exchangeLine(trigger.addressed.exchange));

  const waited = trigger.waited ?? [];
  if (waited.length > 0) {
    lines.push(introOf(waited.length + (trigger.kind === "user" ? 0 : 1), wording));
    for (const item of waited) lines.push(...waitedLines(item, nowMs, wording));
  }

  if (trigger.signals) {
    for (const group of trigger.signals) {
      if (group.overflow !== undefined) continue;
      const envelope = group.envelope;
      const prefix = `signal [${oneLine(envelope.source)}/${oneLine(envelope.event_type)} @${clockOf(envelope.occurred_at)} local, ${ageOf(envelope.occurred_at, nowMs)}${isRequestedReminder(group) ? ", requested reminder" : ""}, id ${oneLine(envelope.event_id)}]:`;
      if (group.items.length === 0) {
        lines.push(`${prefix} (no payload)`);
      } else {
        for (const item of group.items) lines.push(`${prefix} ${oneLine(JSON.stringify(item))}`);
      }
    }
    const overflow = overflowLine(trigger.signals);
    if (overflow) lines.push(overflow);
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
  body: (cc) => {
    const line = renderBody(cc.body_state);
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
  lines.push(...renderLetters(clientContext.letters, nowMs));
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
