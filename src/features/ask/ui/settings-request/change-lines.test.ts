/** change-lines.test.ts — the Settings request card's change and why lines. */

import { beforeEach, expect, it } from "vitest";
import type { SettingsChange } from "../../../../settings/agent-access/document";
import { ROWS } from "../../../../settings/agent-access/rows";
import { setLocale } from "../../../../ui/i18n";
import { PROACTIVE_GAP_UNIT, SCREEN_KNOB_FIELDS } from "../../../quick-controls/ui/constants";
import { changeLine, whyLine } from "./change-lines";

beforeEach(() => setLocale("en"));

it.each([
  ["pace.rest", "character_menu.rest", "off", "morning", "Rest (off → Until tomorrow morning)"],
  ["pace.rest", "character_menu.rest", "focus_25", "off", "Rest (Focus 25 min → off)"],
  [
    "privacy.thread_turns",
    "threadTurns.label",
    "off",
    "every",
    "Tell her about Threads (Off → Every message)",
  ],
  [
    "privacy.thread_turns",
    "threadTurns.label",
    "off",
    "toString",
    "Tell her about Threads (Off → toString)",
  ],
  [
    "privacy.screen_watch.prev_dwell_ms",
    "screen.prev_dwell_label",
    300_000,
    70_000,
    "Leaving an app used for (5 min → 1 min)",
  ],
  [
    "privacy.screen_watch.settle_ms",
    "screen.settle_label",
    0,
    30_000,
    "Ignore glances under (Default → 30 s)",
  ],
  [
    "limits.tier2_max",
    "reactions.rate_tier2_label",
    0,
    3,
    "Max times she speaks up per hour (Default → 3)",
  ],
  [
    "limits.proactive_gap_ms",
    "reactions.pacer_gap_label",
    300_000,
    0,
    "Wait after a conversation (5 min → 0 min)",
  ],
  [
    "privacy.noticing.picture_interval_ms",
    "noticing.timing_picture_interval",
    0,
    600_000,
    "Time between pictures of the same window (Default (3 min) → 10 min)",
  ],
  [
    "privacy.noticing.picture_interval_ms",
    "noticing.timing_picture_interval",
    600_000,
    0,
    "Time between pictures of the same window (10 min → Default (3 min))",
  ],
  [
    "privacy.screen_display",
    "screenshot.source_label",
    0,
    1,
    "Screen to send (Display 1 → Display 2)",
  ],
  [
    "privacy.screen_display",
    "screenshot.source_label",
    null,
    1,
    "Screen to send (Window you're using → Display 2)",
  ],
])("prints %s, labelled %s, from %j to %j as the settings window shows it", (path, labelKey, from, to, line) => {
  const change: SettingsChange = { path, labelKey, from, to };
  expect(changeLine(change)).toBe(line);
});

it.each([
  ["first\nsecond", "first second"],
  ["third\u2028fourth", "third fourth"],
])("prints a value %j on one line as %j", (to, text) => {
  const change: SettingsChange = { path: "x.unknown", labelKey: "screenshot.label", from: "a", to };
  expect(changeLine(change)).toBe(`Send my screen with every message (a → ${text})`);
});

it("prints arrays as items joined by a comma, an empty list as none, and reasons as labels only", () => {
  const reason = (id: string, label: string) => ({
    id,
    label,
    applies: "It applies.",
    skips: "It skips.",
    does: "",
    timing: "now",
    readiness: "normal",
    enabled: true,
  });

  expect(
    changeLine({
      path: "privacy.excluded_apps",
      labelKey: "excluded_apps.label",
      from: [],
      to: ["Slack", "Blender"],
    }),
  ).toBe("Excluded apps (None → Slack, Blender)");
  expect(
    changeLine({
      path: "privacy.excluded_apps",
      labelKey: "excluded_apps.label",
      from: ["Slack", "Blender"],
      to: [],
    }),
  ).toBe("Excluded apps (Slack, Blender → None)");
  expect(
    changeLine({
      path: "character.speaking_reasons",
      labelKey: "speaking_reasons.label",
      from: [reason("stuck", "Stuck"), reason("again", "Looking\nfor it again")],
      to: [reason("late", "Overdoing it")],
    }),
  ).toBe("Reasons to speak up (Stuck, Looking for it again → Overdoing it)");
});

it.each([
  [
    "en",
    {
      id: "stuck",
      label: "Stuck",
      applies: "It applies.",
      skips: "It skips.",
      does: "Open the tab again",
      timing: "now",
      readiness: "normal",
      enabled: true,
      rest_until: "2099-01-01",
    },
    {
      id: "late",
      label: "Overdoing it",
      applies: "It applies.",
      skips: "It skips.",
      does: "Suggest a break",
      timing: "break",
      readiness: "normal",
      enabled: true,
    },
    "Reasons to speak up (Stuck · Do this: Open the tab again · Back on January 1 → Overdoing it · Do this: Suggest a break)",
  ],
  [
    "ko",
    {
      id: "stuck",
      label: "막힌 것",
      applies: "그런 상황일 때",
      skips: "이럴 땐 넘어가기",
      does: "탭을 다시 열어요",
      timing: "now",
      readiness: "normal",
      enabled: true,
      rest_until: "2099-01-01",
    },
    {
      id: "late",
      label: "쉬어야 할 때",
      applies: "그런 상황일 때",
      skips: "이럴 땐 넘어가기",
      does: "쉬자고 해요",
      timing: "break",
      readiness: "normal",
      enabled: true,
    },
    "말 거는 이유 (막힌 것 · 이렇게 해줘: 탭을 다시 열어요 · 1월 1일부터 다시 말해요 → 쉬어야 할 때 · 이렇게 해줘: 쉬자고 해요)",
  ],
  [
    "ja",
    {
      id: "stuck",
      label: "行き詰まっているところ",
      applies: "こんなとき",
      skips: "こんなときは見送る",
      does: "タブをもう一度開く",
      timing: "now",
      readiness: "normal",
      enabled: true,
      rest_until: "2099-01-01",
    },
    {
      id: "late",
      label: "休んだほうがいいとき",
      applies: "こんなとき",
      skips: "こんなときは見送る",
      does: "休もうと伝える",
      timing: "break",
      readiness: "normal",
      enabled: true,
    },
    "話しかける理由（行き詰まっているところ · してほしいこと: タブをもう一度開く · 1月1日まで休む → 休んだほうがいいとき · してほしいこと: 休もうと伝える）",
  ],
])("names what she does and when she rests on the change line in %s", (locale, from, to, line) => {
  setLocale(locale as "en" | "ko" | "ja");
  expect(
    changeLine({
      path: "character.speaking_reasons",
      labelKey: "speaking_reasons.label",
      from: [from],
      to: [to],
    }),
  ).toBe(line);
});

it("prints each duration row in the unit its settings window row uses", () => {
  const unitOf = (path: string) => ROWS.find((row) => row.path === path)?.unit;
  const drift = SCREEN_KNOB_FIELDS.filter((field) => {
    const unit = unitOf(`privacy.screen_watch.${field.key}`);
    return unit?.per !== field.unitMs || unit.suffixKey !== field.suffixKey;
  });
  expect(drift.map((field) => field.key)).toEqual([]);
  const gap = unitOf("limits.proactive_gap_ms");
  expect([gap?.per, gap?.suffixKey]).toEqual([
    PROACTIVE_GAP_UNIT.unitMs,
    PROACTIVE_GAP_UNIT.suffixKey,
  ]);
});

it.each([
  ["to see\nyour code", "“to see your code”"],
  ["a".repeat(300), `“${"a".repeat(200)}”`],
])("prints the why %j as %j, one line of at most 200 characters", (why, line) => {
  expect(whyLine(why)).toBe(line);
});

it("names only the reasons a write changes, adds or removes", () => {
  setLocale("en");
  const row = (id: string, label: string, does = "") => ({
    id,
    label,
    applies: "It applies.",
    skips: "",
    does,
    timing: "now",
    readiness: "normal",
    enabled: true,
  });
  expect(
    changeLine({
      path: "character.speaking_reasons",
      labelKey: "speaking_reasons.label",
      from: [row("again", "Again"), row("stuck", "Stuck"), row("late", "Late")],
      to: [row("again", "Again"), row("stuck", "Stuck", "Search"), row("tea", "Tea")],
    }),
  ).toBe("Reasons to speak up (Stuck, Late → Stuck · Do this: Search, Tea)");
});
