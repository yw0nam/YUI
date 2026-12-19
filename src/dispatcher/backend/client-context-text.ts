/**
 * Renders a ClientContext into the compact `key: value` plain-line prompt block sent to the
 * backend. The block is prose for the model inside the user message. A backend integration in
 * this repository reads the word after `trigger:` on the headline and the whole
 * `trigger: user message` line with its idle clause, so those shapes stay stable.
 */

import type { ClientContext, TriggerMeta, TurnEnded } from "../../contract";
import { oneLine, stripContextTags } from "../../io/chat/one-line";
import { renderGuideBlock } from "../../io/guide/guide-docs";
import type { ContextWordingOverrides } from "../../settings/backend/context-wording-settings";
import { interpolateWording } from "./context-wording";
import {
  ageOf,
  clockOf,
  eventPhrase,
  localStamp,
  minutesSince,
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

function renderBody(bodyState: ClientContext["body_state"], nowMs: number): string | undefined {
  if (!bodyState) return undefined;
  const perchedOn = bodyState.posture.perched_on;
  const onLabel = perchedOn?.app ?? perchedOn?.window_title;
  const on = onLabel ? ` on ${oneLine(onLabel)}` : "";
  const mins = minutesSince(bodyState.since, nowMs);
  return `body: ${bodyState.posture.state}${on} (for ${mins}min)`;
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
    `mood: ${mood.emotion_id} (${mood.band}, for ${minutesSince(mood.updated_at, nowMs)}min) — "${oneLine(mood.reason)}"`,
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
  trigger: TriggerMeta,
  nowMs: number,
  wording: ContextWordingOverrides | undefined,
): string[] {
  const lines: string[] = [
    `trigger: ${eventPhrase(trigger, nowMs, wording)}${triggerAgeSuffix(trigger, nowMs)}`,
  ];
  const reacted = reactedLine(trigger.reacted);
  if (reacted) lines.push(reacted);
  if (trigger.cue?.context) lines.push(renderCueNote(trigger.cue.context, wording));
  if (trigger.milestone) {
    const lastTogether = lastTogetherOf(trigger.milestone, nowMs);
    if (lastTogether) lines.push(lastTogether);
  }
  if (trigger.addressed?.exchange) lines.push(exchangeLine(trigger.addressed.exchange));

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

export function renderClientContext(
  clientContext: ClientContext,
  nowMs: number,
  wording?: ContextWordingOverrides,
): string {
  const lines: string[] = [`time: ${clientContext.env.timestamp} (${clientContext.env.timezone})`];

  const frontmost = renderFrontmost(clientContext.env.frontmost, nowMs);
  if (frontmost) lines.push(frontmost);

  const dnd = renderDoNotDisturb(clientContext.do_not_disturb, nowMs, wording);
  if (dnd) lines.push(dnd);

  const screenshot = renderScreenshot(clientContext.screenshot, wording);
  if (screenshot) lines.push(screenshot);

  const body = renderBody(clientContext.body_state, nowMs);
  if (body) lines.push(body);

  lines.push(...renderRelations(clientContext.relations, nowMs));
  lines.push(...renderMood(clientContext.mood, nowMs, wording));
  const together = renderTogether(clientContext.together);
  if (together) lines.push(together);

  const openCharacters = renderOpenCharacters(clientContext.open_characters);
  if (openCharacters) lines.push(openCharacters);

  const threads = renderThreadsWaiting(clientContext.threads_waiting);
  if (threads) lines.push(threads);

  lines.push(...renderThreadsAttached(clientContext.threads_attached));
  lines.push(...renderFilesAttached(clientContext.files_attached));

  const tools = renderToolSwitches(clientContext.tool_switches);
  if (tools) lines.push(tools);

  const previous = renderPrevious(clientContext.previous, nowMs);
  if (previous) lines.push(previous);

  lines.push(...renderOverheard(clientContext.overheard, nowMs));

  lines.push(...renderTrigger(clientContext.trigger, nowMs, wording));

  if (clientContext.trigger.guide) lines.push(renderGuideBlock(clientContext.trigger.guide));

  const skill = renderSkill(clientContext.skill);
  if (skill) lines.push(skill);

  return lines.join("\n");
}
