// @vitest-environment jsdom
// Her day at the panel's public entry: the strip's pace runs, the greeting marks and the edited card's spans.

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createActiveHoursSettings } from "../../../../../settings/active-hours/active-hours-settings";
import { createBasePaceSettings } from "../../../../../settings/active-hours/base-pace-settings";
import type { Span } from "../../../../../settings/active-hours/spans";
import { createProactiveSettings } from "../../../../../settings/cues/proactive-settings";
import { createScheduleSettings } from "../../../../../settings/cues/schedule-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let qc: ReturnType<typeof createQuickControls> | undefined;

beforeEach(() => {
  let rafId = 0;
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
    cb(0);
    return ++rafId;
  });
  vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
  localStorage.clear();
  localStorage.setItem(
    "yui.presets",
    JSON.stringify({ active: "mio", list: [{ id: "mio", name: "Mio" }] }),
  );
  setLocale("en");
  document.body.innerHTML = "<div></div>";
});

afterEach(() => {
  act(() => qc?.dispose());
  qc = undefined;
  document.body.innerHTML = "";
  localStorage.clear();
  vi.restoreAllMocks();
});

function buildDay(spans: Span[] | null) {
  const mount = document.body.firstElementChild as HTMLElement;
  const activeHoursSettings = createActiveHoursSettings();
  if (spans) activeHoursSettings.setSpans([...spans]);
  const basePaceSettings = createBasePaceSettings();
  const scheduleSettings = createScheduleSettings({ locale: "en" });
  const proactiveSettings = createProactiveSettings({ locale: "en" });
  qc = createQuickControls({
    ...defaultQcArgs(mount),
    basePaceSettings,
    activeHoursSettings,
    scheduleSettings,
    proactiveSettings,
  });
  qc.open({ page: "talk" });
  const panel = qc.el.querySelector<HTMLElement>("#yui-panel-talk")!;
  const texts = (selector: string) =>
    [...panel.querySelectorAll(selector)].map((el) => el.textContent);
  return { panel, texts, activeHoursSettings, scheduleSettings, proactiveSettings };
}

describe("Talk first — her day", () => {
  it.each([
    [
      "an evening span",
      [
        { start: "09:00", end: "18:00", pace: "normal" },
        { start: "18:00", end: "23:00", pace: "low" },
      ],
      ["Normal", "Less", "Normal"],
      ["09:00", "12:00", "18:00", "23:00"],
    ],
    ["no spans and no card spans", null, ["Normal"], ["09:00", "12:00", "18:00", "23:00"]],
    [
      "an off night",
      [{ start: "22:00", end: "06:00", pace: "off" }],
      ["Replies only", "Normal", "Replies only"],
      ["09:00", "12:00", "18:00"],
    ],
  ] as const)("draws the edited character's day with %s", (_name, spans, runs, greetings) => {
    const { panel, texts } = buildDay(spans ? [...spans] : null);

    expect(
      [...panel.querySelectorAll(".yui-tabgroup__title")].map((el) => el.textContent),
    ).toContain("Mio's day");
    expect(panel.querySelector(".yui-day__name")).toBeNull();
    expect(texts(".yui-day__run")).toEqual(runs);
    expect(texts(".yui-day__marks .yui-day__at")).toEqual(greetings);
    expect(panel.querySelectorAll(".yui-day__greeting")).toHaveLength(greetings.length);
    expect(panel.querySelector(".yui-sec__foot")).toBeNull();
  });

  it("drops the greeting marks and reads both rows Off while their cue lists are off", () => {
    const { panel, scheduleSettings, proactiveSettings } = buildDay(null);

    expect(panel.querySelectorAll(".yui-day__greeting")).toHaveLength(4);
    act(() => {
      scheduleSettings.setEnabled(false);
      proactiveSettings.setEnabled(false);
    });

    expect(panel.querySelectorAll(".yui-day__greeting")).toHaveLength(0);
    const values = [...panel.querySelectorAll<HTMLElement>(".yui-disclosure-row")].map((row) => ({
      label: row.querySelector(".yui-disclosure-row__head .yui-row__label")?.textContent,
      value: row.querySelector(".yui-disclosure-row__value")?.textContent,
    }));
    expect(values).toEqual([
      { label: "Active hours", value: "Change" },
      { label: "Greetings", value: "Off" },
      { label: "Quiet for a while", value: "Off" },
    ]);
  });

  it("redraws the runs when the spans change", () => {
    const { texts, activeHoursSettings } = buildDay(null);

    expect(texts(".yui-day__run")).toEqual(["Normal"]);
    act(() => activeHoursSettings.setSpans([{ start: "09:00", end: "18:00", pace: "low" }]));

    expect(texts(".yui-day__run")).toEqual(["Normal", "Less", "Normal"]);
  });
});
