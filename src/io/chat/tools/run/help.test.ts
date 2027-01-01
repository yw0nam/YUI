/** help.test.ts — help() prints the yui API, a settings type with one literal line per exposed row, and nine rules. */

import { describe, expect, expectTypeOf, it } from "vitest";
import type { StateSnapshot } from "../../../../contract";
import { createPluginsApi } from "../../../../features/plugins";
import { createTerminalApi, createThreadsApi } from "../../../../features/threads";
import { fillerEmotionRows } from "../../../../settings/agent-access/filler-emotion-rows";
import { createGuideApi } from "../../../guide/guide-docs";
import type { McpHost } from "../../../mcp-host/mcp-host";
import { createLookApi } from "../avatar";
import { createActivityApi } from "./activity-api";
import { helpText } from "./help";
import type { InfoDoc } from "./info-api";
import type { RequestPlugin } from "./plugin-request-frame";
import { type SelectionPort, selectionRows } from "./selection-rows";
import type { WriteResults } from "./settings-api";
import { createWaitingApi } from "./waiting-api";

const label = (key: string) => `L(${key})`;
const pick = (id: string): SelectionPort => ({
  list: () => [{ id }],
  getActiveId: () => id,
  swap: async () => {},
});
const rows = [
  ...selectionRows({ vrm: pick("yui"), speaker: pick("soft") }),
  ...fillerEmotionRows(() => ({})),
];
const text = helpText(label, rows);
/** The namespace blocks merged so far, in help()'s order. */
const declarations = [
  createGuideApi().declaration,
  createTerminalApi({ invoke: async () => "" }).declaration,
  createPluginsApi({ host: {} as McpHost, request: {} as RequestPlugin }).declaration,
  createLookApi(() => null).declaration,
  createThreadsApi({ threads: () => [] }).declaration,
  createWaitingApi({ waiting: () => [], ended: async () => [] }).declaration,
  createActivityApi({ search: async () => [], noticing: () => ({ enabled: true }) }).declaration,
];
/** The main window's help() text, whose size the budget pins. */
const main = helpText(label, rows, declarations);
const joined = helpText(label, rows, ["  a: {};", "  b: {};"]);

/** The type's leaves, in order: the dotted path of each `name: type;` line and the comment above it. */
function leaves(help: string) {
  const body = help.slice(help.indexOf("type SettingsDoc = {"));
  const keys: string[] = [];
  const found: { path: string; type: string; comment: string }[] = [];
  let comment = "";
  for (const line of body.split("\n").slice(1)) {
    const note = line.match(/^\s*\/\*\* (.*) \*\/$/);
    const open = line.match(/^\s*(\w+): \{$/);
    const leaf = line.match(/^\s*(\w+): (.*);$/);
    if (note) comment = note[1]!;
    else if (open) keys.push(open[1]!);
    else if (leaf) {
      found.push({ path: [...keys, leaf[1]!].join("."), type: leaf[2]!, comment });
      comment = "";
    } else if (/^\s*\};?$/.test(line)) {
      if (keys.length === 0) break;
      keys.pop();
    }
  }
  return found;
}

describe("helpText", () => {
  it("prints one literal line for every exposed row, in document order", () => {
    expect(leaves(text)).toEqual([
      { path: "voice.output", type: "boolean", comment: "L(tts_output.label) [char, direct]" },
      {
        path: "voice.one_at_a_time",
        type: "boolean",
        comment: "L(one_voice.label) [global, direct]",
      },
      {
        path: "voice.filler.enabled",
        type: "boolean",
        comment: "L(filler.enable_label) [char, direct]",
      },
      {
        path: "voice.filler.language",
        type: '"ja" | "en" | "ko"',
        comment:
          "L(filler.lang_label) [char, direct]; phrases below are for this language; [] uses the default; up to 10 lines of 80 characters each",
      },
      {
        path: "voice.filler.phrases.first",
        type: "string[]",
        comment: "L(filler.first_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.sleep_talk",
        type: "string[]",
        comment: "L(filler.sleep_talk_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.wake_light",
        type: "string[]",
        comment: "L(filler.wake_light_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.wake_deep",
        type: "string[]",
        comment: "L(filler.wake_deep_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.repeat",
        type: "string[]",
        comment: "L(filler.repeat_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.long_wait",
        type: "string[]",
        comment: "L(filler.long_wait_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.timeout",
        type: "string[]",
        comment: "L(filler.timeout_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.unreachable",
        type: "string[]",
        comment: "L(filler.unreachable_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.threads_open",
        type: "string[]",
        comment: "L(filler.threads_open_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.threads_raise",
        type: "string[]",
        comment: "L(filler.threads_raise_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.ask_allow",
        type: "string[]",
        comment: "L(filler.ask_allow_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.ask_choose",
        type: "string[]",
        comment: "L(filler.ask_choose_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.ask_allow_interject",
        type: "string[]",
        comment: "L(filler.ask_allow_interject_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.ask_choose_interject",
        type: "string[]",
        comment: "L(filler.ask_choose_interject_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.resume",
        type: "string[]",
        comment: "L(filler.resume_label) [char, direct]",
      },
      {
        path: "voice.filler.phrases.quit_confirm",
        type: "string[]",
        comment: "L(filler.quit_confirm_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.first",
        type: "FillerEmotion | null",
        comment:
          'L(filler.first_label) [char, direct]; reads as the emotion in use; null goes back to the default; the value holds for every language; "none" is no emotion',
      },
      {
        path: "voice.filler.emotions.sleep_talk",
        type: "FillerEmotion | null",
        comment: "L(filler.sleep_talk_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.wake_light",
        type: "FillerEmotion | null",
        comment: "L(filler.wake_light_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.wake_deep",
        type: "FillerEmotion | null",
        comment: "L(filler.wake_deep_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.repeat",
        type: "FillerEmotion | null",
        comment: "L(filler.repeat_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.long_wait",
        type: "FillerEmotion | null",
        comment: "L(filler.long_wait_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.timeout",
        type: "FillerEmotion | null",
        comment: "L(filler.timeout_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.unreachable",
        type: "FillerEmotion | null",
        comment: "L(filler.unreachable_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.threads_open",
        type: "FillerEmotion | null",
        comment: "L(filler.threads_open_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.threads_raise",
        type: "FillerEmotion | null",
        comment: "L(filler.threads_raise_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.ask_allow",
        type: "FillerEmotion | null",
        comment: "L(filler.ask_allow_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.ask_choose",
        type: "FillerEmotion | null",
        comment: "L(filler.ask_choose_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.ask_allow_interject",
        type: "FillerEmotion | null",
        comment: "L(filler.ask_allow_interject_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.ask_choose_interject",
        type: "FillerEmotion | null",
        comment: "L(filler.ask_choose_interject_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.resume",
        type: "FillerEmotion | null",
        comment: "L(filler.resume_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.quit_confirm",
        type: "FillerEmotion | null",
        comment: "L(filler.quit_confirm_label) [char, direct]",
      },
      {
        path: "voice.filler.emotions.tool",
        type: "FillerEmotion | null",
        comment: "L(filler.tool_label) [char, direct]",
      },
      {
        path: "voice.readings",
        type: "string",
        comment:
          "L(reading.section) [global, direct]; one surface=reading per line; up to 16384 characters",
      },
      {
        path: "voice_input.silence_ms",
        type: "number",
        comment: "L(voice_input.silence_label) [global, direct]; 500..3000",
      },
      {
        path: "voice_input.barge_in",
        type: "boolean",
        comment: "L(voice_input.bargein_label) [global, direct]",
      },
      {
        path: "character.reasoning_effort",
        type: '"default" | "none" | "minimal" | "low" | "medium"',
        comment: "L(reasoning.label) [char, direct]",
      },
      {
        path: "character.active_hours",
        type: '{ start: "HH:MM"; end: "HH:MM"; pace: "high" | "normal" | "low" | "off" }[] | null',
        comment: "L(active_hours.label) [char, direct]",
      },
      {
        path: "character.speaking_reasons",
        type: '{ id: string; label: string; applies: string; skips: string; does: string; timing: "urgent" | "now" | "break"; readiness: "low" | "normal" | "high"; enabled: boolean; by?: "agent"; until?: string; rest_until?: string; once?: true }[]',
        comment:
          "L(speaking_reasons.label) [char, direct]; does is what she does about it with her own tools before she speaks; rest_until is set for a reason the user turned down; urgent is the user's to set",
      },
      {
        path: "character.body",
        type: "string",
        comment: "L(run.body_label) [char, direct]; id from yui.info.read().bodies",
      },
      {
        path: "character.voice",
        type: "string",
        comment: "L(run.voice_label) [char, direct]; id from yui.info.read().voices",
      },
      {
        path: "user.name",
        type: "string",
        comment:
          "L(card.user_name) [global, direct]; no leading or trailing spaces; up to 64 characters",
      },
      {
        path: "appearance.theme",
        type: '"dawn" | "hearth" | "system"',
        comment: "L(appearance.label) [global, direct]",
      },
      {
        path: "appearance.text_size",
        type: "0.9 | 1 | 1.125 | 1.25 | 1.4",
        comment: "L(textsize.label) [global, direct]",
      },
      {
        path: "bubble.display",
        type: '"recede" | "keep" | "voice_only"',
        comment: "L(bubble_display.label) [global, direct]",
      },
      { path: "body.gaze", type: "boolean", comment: "L(gaze.label) [global, direct]" },
      { path: "body.climb", type: "boolean", comment: "L(climb.label) [global, direct]" },
      { path: "body.fall", type: "boolean", comment: "L(fall.label) [global, direct]" },
      {
        path: "body.mouth_gain",
        type: "number",
        comment: "L(expression.mouth_label) [global, direct]; 0.5..6",
      },
      {
        path: "pace.base",
        type: '"high" | "normal" | "low"',
        comment: "L(base_pace.title) [global, direct]",
      },
      {
        path: "pace.rest",
        type: '"hour" | "tonight" | "morning" | "until_off" | "focus_25" | "focus_50" | "off"',
        comment: "L(character_menu.rest) [global, allow]",
      },
      {
        path: "threads.reactions",
        type: "boolean",
        comment: "L(threadReactions.label) [global, direct]",
      },
      {
        path: "threads.reaction_count",
        type: "0 | 2 | 3 | 5",
        comment: "L(threadReactionThresholds.count_label) [global, direct]",
      },
      {
        path: "threads.reaction_wait_min",
        type: "0 | 5 | 10 | 30",
        comment: "L(threadReactionThresholds.wait_label) [global, direct]",
      },
      {
        path: "relations.enabled",
        type: "boolean",
        comment: "L(relations.section) [global, direct]",
      },
      {
        path: "unified_chat",
        type: "boolean",
        comment: "L(unified.enable_label) [global, direct]",
      },
      {
        path: "performance.idle_throttle",
        type: "boolean",
        comment: "L(perf.idle_label) [global, direct]",
      },
      {
        path: "privacy.screenshot",
        type: "boolean",
        comment: "L(screenshot.label) [global, allow]",
      },
      {
        path: "privacy.screen_requests",
        type: "boolean",
        comment: "L(screenshot.request_label) [global, allow]",
      },
      {
        path: "privacy.screen_display",
        type: "number | null",
        comment:
          "L(screenshot.source_label) [global, allow]; null means a front_window source and cannot be written; index from yui.info.read().monitors",
      },
      {
        path: "privacy.screen_watch.enabled",
        type: "boolean",
        comment: "L(screen.label) [global, allow]",
      },
      {
        path: "privacy.screen_watch.prev_dwell_ms",
        type: "number",
        comment:
          "L(screen.prev_dwell_label) [global, allow]; 0 means YUI's default; 0..86400000 integer",
      },
      {
        path: "privacy.screen_watch.settle_ms",
        type: "number",
        comment:
          "L(screen.settle_label) [global, allow]; 0 means YUI's default; 0..86400000 integer",
      },
      {
        path: "privacy.screen_watch.long_session_ms",
        type: "number",
        comment:
          "L(screen.long_session_label) [global, allow]; 0 means YUI's default; 0..86400000 integer",
      },
      {
        path: "privacy.external_signals",
        type: "boolean",
        comment: "L(agentNotify.label) [global, allow]",
      },
      {
        path: "privacy.thread_turns",
        type: '"off" | "notable" | "every"',
        comment: "L(threadTurns.label) [global, allow]",
      },
      {
        path: "privacy.noticing.enabled",
        type: "boolean",
        comment: "L(noticing.label) [global, allow]",
      },
      {
        path: "privacy.noticing.paused",
        type: "boolean",
        comment: "L(noticing.paused_label) [global, allow]",
      },
      {
        path: "privacy.noticing.send_conversation",
        type: "boolean",
        comment: "L(noticing.talk_label) [global, allow]",
      },
      {
        path: "privacy.noticing.picture_interval_ms",
        type: "number",
        comment:
          "L(noticing.timing_picture_interval) [global, allow]; 0 means YUI's default; 60000..3600000 integer",
      },
      {
        path: "privacy.noticing.settle_ms",
        type: "number",
        comment:
          "L(noticing.timing_settle) [global, allow]; 0 means YUI's default; 5000..600000 integer",
      },
      {
        path: "privacy.noticing.away_ms",
        type: "number",
        comment:
          "L(noticing.timing_away) [global, allow]; 0 means YUI's default; 60000..3600000 integer",
      },
      {
        path: "privacy.noticing.break_wait_ms",
        type: "number",
        comment:
          "L(noticing.timing_break_wait) [global, allow]; 0 means YUI's default; 60000..14400000 integer",
      },
      {
        path: "privacy.noticing.response_timeout_ms",
        type: "number",
        comment:
          "L(noticing.timing_response_timeout) [global, allow]; 0 means YUI's default; 3000..30000 integer",
      },
      {
        path: "privacy.excluded_apps",
        type: "string[]",
        comment: "L(excluded_apps.label) [global, allow]",
      },
      {
        path: "limits.tier2_max",
        type: "number",
        comment:
          "L(reactions.rate_tier2_label) [global, allow]; 0 means YUI's default; 0..999 integer",
      },
      {
        path: "limits.urgent_max",
        type: "number",
        comment:
          "L(reactions.rate_urgent_label) [global, allow]; 0 means YUI's default; 0..999 integer",
      },
      {
        path: "limits.addressed_chain_max",
        type: "number",
        comment:
          "L(reactions.rate_addressed_label) [global, allow]; 0 means YUI's default; 0..999 integer",
      },
      {
        path: "limits.proactive_gap_ms",
        type: "number",
        comment:
          "L(reactions.pacer_gap_label) [global, allow]; 0 turns the wait off; 0..10800000 integer",
      },
    ]);
  });

  it("prints the tag legend and the read and write docs", () => {
    expect(text).toContain(
      "// [char|global, direct|allow]: char = this character, global = every character; direct = written at once, allow = waits for the user, 60 s once the card shows.",
    );
    expect(text).toContain(
      "/** This character's settings and the global ones, as one JSON document. */",
    );
    expect(text).toContain(
      '/** JSON merge patch (RFC 7396) on that document; list rows take the whole list, null resets character.active_hours and voice.filler.emotions rows; a non-object patch or non-string why answers { "*": "error: ..." }; allow paths wait for the user, 60 s once the card shows. */',
    );
    expect(text).toContain(
      `write(patch: object, opts?: { why?: string }): Promise<Record<string, "ok" | "denied" | "no answer" | \`ok: \${string}\` | \`denied: \${string}\` | \`error: \${string}\`>>;`,
    );
    expect(text).toContain(
      "monitors: { index: number; name?: string; width?: number; height?: number }[]",
    );
    expectTypeOf<InfoDoc>().toEqualTypeOf<{
      os: "macos" | "windows" | "other";
      bodies: { id: string; label: string }[];
      voices: { id: string; label: string }[];
      monitors: { index: number; name?: string; width?: number; height?: number }[];
    }>();
    expectTypeOf<WriteResults>().toEqualTypeOf<
      Record<
        string,
        "ok" | "denied" | "no answer" | `ok: ${string}` | `denied: ${string}` | `error: ${string}`
      >
    >();
  });

  it("prints the StateSnapshot return type of yui.state.read()", () => {
    expect(main).toContain(
      'state: { read(): Promise<{ time: string; timezone: string; body: { posture: { state: "standing" | "sitting" | "peeking" | "dragging" | "walking" | "climbing" | "falling"; seat?: "armchair"; perched_on?: { app?: string; window_title?: string; edge?: "top" | "left" | "right" } }; since: number; for_min: number; place: "desktop" | "settings_stage"; holding: "quit_pill" | "notepad" | null; mouth: "taped" | null; away: "stepped_aside" | "presenting" | "screen_locked" | null; doze?: { for_min: number; woke_min_ago: number | null }; window_push?: { window: string; action: "push" | "kick"; ago_min: number }; position: { x: number; y: number; monitor: number | null } | null; moving: boolean; vrm_id: string | null; vrm_label: string | null }; output: { voice: "on" | "off" | "unreachable"; bubble: "always" | "voice_only" }; frontmost?: { app?: string; window_title?: string; since: number }; do_not_disturb?: { kind: "rest" | "focus" | "off_span"; since?: number; ends_local?: string; waiting?: number; replies?: "written" | "spoken" }; mood: { emotion_id: "sad" | "happy" | "relaxed" | "sleepy" | "angry" | "embarrassed"; intensity: "low" | "medium" | "high"; reason: string; updated_at: number; for_min: number } | null; relations: { target: string; attitude: "hostile" | "cold" | "neutral" | "warm" | "close"; delta: number; why: string; at: number; note?: string }[]; together: { first_met_on: string; day: number } | null; last_together: string | null; characters: { name: string; open: boolean; me: boolean }[]; running_since: string; permissions: { screen_recording: "granted" | "denied" | "unknown" }; decision_model: "connected" | "off" | "refused" | "used_up" | "unreachable"; threads_waiting?: { total: number; by_source: { source: string; count: number }[] } }> };',
    );

    // The printed shape cannot drift from the real StateSnapshot type.
    expectTypeOf<StateSnapshot>().toEqualTypeOf<{
      time: string;
      timezone: string;
      body: {
        posture: {
          state:
            | "standing"
            | "sitting"
            | "peeking"
            | "dragging"
            | "walking"
            | "climbing"
            | "falling";
          seat?: "armchair";
          perched_on?: { app?: string; window_title?: string; edge?: "top" | "left" | "right" };
        };
        since: number;
        for_min: number;
        place: "desktop" | "settings_stage";
        holding: "quit_pill" | "notepad" | null;
        mouth: "taped" | null;
        away: "stepped_aside" | "presenting" | "screen_locked" | null;
        doze?: { for_min: number; woke_min_ago: number | null };
        window_push?: {
          window: string;
          action: "push" | "kick";
          ago_min: number;
        };
        position: { x: number; y: number; monitor: number | null } | null;
        moving: boolean;
        vrm_id: string | null;
        vrm_label: string | null;
      };
      output: {
        voice: "on" | "off" | "unreachable";
        bubble: "always" | "voice_only";
      };
      frontmost?: { app?: string; window_title?: string; since: number };
      do_not_disturb?: {
        kind: "rest" | "focus" | "off_span";
        since?: number;
        ends_local?: string;
        waiting?: number;
        replies?: "written" | "spoken";
      };
      mood: {
        emotion_id: "sad" | "happy" | "relaxed" | "sleepy" | "angry" | "embarrassed";
        intensity: "low" | "medium" | "high";
        reason: string;
        updated_at: number;
        for_min: number;
      } | null;
      relations: {
        target: string;
        attitude: "hostile" | "cold" | "neutral" | "warm" | "close";
        delta: number;
        why: string;
        at: number;
        note?: string;
      }[];
      together: { first_met_on: string; day: number } | null;
      last_together: string | null;
      characters: { name: string; open: boolean; me: boolean }[];
      running_since: string;
      permissions: { screen_recording: "granted" | "denied" | "unknown" };
      decision_model: "connected" | "off" | "refused" | "used_up" | "unreachable";
      threads_waiting?: { total: number; by_source: { source: string; count: number }[] };
    }>();
  });

  it("declares the window's namespaces inside yui, then the image handle, timers, help and console", () => {
    expect(joined).toContain(
      '  info: { read(): Promise<{ os: "macos" | "windows" | "other"; bodies: { id: string; label: string }[]; voices: { id: string; label: string }[]; monitors: { index: number; name?: string; width?: number; height?: number }[] }> };\n  a: {};\n  b: {};\n};\n',
    );
    expect(joined).toContain(
      `};\n/** An image a yui call made; it reaches the model only when the returned value holds it. */\ntype ImageHandle = { image: number };\n/** Waits count: the whole call ends after 121 s, and its logs and answers are then lost. */\ndeclare function setTimeout(fn: (...a: any[]) => void, ms?: number, ...a: unknown[]): number;\ndeclare function clearTimeout(id?: number): void;\ndeclare function help(topic?: \`plugin:\${string}\`): Promise<string>;\ndeclare const console: { log(...a: unknown[]): void };\n`,
    );
  });

  it("declares FillerEmotion once and references it on the filler emotion rows", () => {
    expect(text.match(/type FillerEmotion = /g)).toHaveLength(1);
    expect(text).toContain(
      'type FillerEmotion = "neutral" | "happy" | "angry" | "sad" | "relaxed" | "surprised" | "thinking" | "curious" | "sleepy" | "embarrassed" | "none";',
    );
    expect(leaves(text)).toContainEqual({
      path: "voice.filler.emotions.first",
      type: "FillerEmotion | null",
      comment:
        'L(filler.first_label) [char, direct]; reads as the emotion in use; null goes back to the default; the value holds for every language; "none" is no emotion',
    });
  });

  it("declares the yui API and nine rules, under 17,200", () => {
    expect(main).toContain("declare const yui:");
    expect(main).not.toContain("declare function help(): string;");
    expect(main).toContain("  waiting: {");
    expect(main).toContain('decision_model: "connected"');
    expect(main).toContain("  activity: {");
    expect(main).toContain(
      "3. Put every setting that needs Allow into one write, with a why the user reads on the card; a second such write while one waits answers an error.",
    );
    expect(main).toContain("under writes");
    expect(main).toContain(
      "6. After denied or no answer, tell the user in your own words and do not repeat the same write in this turn. Text after ok: or denied: is the user's note to you.",
    );
    expect(main).toContain(
      "7. Await one call that waits for the user's Allow (a write with allow rows, terminal.read, terminal.write) before you start another.",
    );
    expect(main).toContain(
      "8. A yui call that fails returns its error text; only a wrong argument throws.",
    );
    expect(main).toContain(
      `9. Before calling a plugin tool, read each name in its skills with help("plugin:<name>"). To add a plugin, read help("plugin:add-plugin") first.`,
    );
    expect(main.match(/^\d\. /gm)).toHaveLength(9);
    expect(new TextEncoder().encode(main).length).toBeLessThan(17200);
  });
});
