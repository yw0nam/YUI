// @vitest-environment jsdom
// Search over the mounted tab panels: matches from every tab show together under their tab's name,
// rows and groups without a match hide, a closed fold holding a match opens, and an empty result says so.

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createActiveHoursSettings } from "../../../../settings/active-hours/active-hours-settings";
import { createBasePaceSettings } from "../../../../settings/active-hours/base-pace-settings";
import { createGuardrailsSettings } from "../../../../settings/backend/guardrails-settings";
import { createFlagSettings } from "../../../../settings/persisted-store";
import { createPetWindows } from "../../../../settings/preset/pet-windows";
import { createPresetRegistry } from "../../../../settings/preset/preset-registry";
import { createThreadReactionThresholdsSettings } from "../../../../settings/threads/thread-reaction-thresholds-settings";
import { setLocale } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs } from "../test-helpers";

beforeEach(() => {
  setLocale("en");
});

afterEach(() => {
  document.body.innerHTML = "";
  setLocale("en");
  localStorage.removeItem("yui.presets");
  localStorage.removeItem("yui.windows");
});

function build(args: Partial<Parameters<typeof createQuickControls>[0]> = {}) {
  const mount = document.body.appendChild(document.createElement("div"));
  const qc = createQuickControls({
    ...defaultQcArgs(mount),
    gazeSettings: createFlagSettings(true),
    onResetViewpoint: vi.fn(),
    presetRegistry: createPresetRegistry(),
    petWindows: createPetWindows(),
    threadReactionsSettings: createFlagSettings(true),
    threadReactionThresholdsSettings: createThreadReactionThresholdsSettings(),
    rateLimitSettings: createGuardrailsSettings(),
    ...args,
  });
  const input = qc.el.querySelector<HTMLInputElement>(".yui-search__input")!;
  const search = (q: string) => {
    act(() => {
      fireEvent.change(input, { target: { value: q } });
    });
  };
  const panel = (id: string) => qc.el.querySelector<HTMLElement>(`#yui-panel-${id}`);
  const visible = (id: string) => {
    const p = panel(id);
    return !!p && !p.hidden;
  };
  const heading = (id: string) =>
    panel(id)?.querySelector(".yui-tabpanel__search-title")?.textContent;
  const empty = () => qc.el.querySelector<HTMLElement>(".yui-search__empty");
  return { qc, input, search, panel, visible, heading, empty };
}

it("shows matching rows from every tab together under each tab's name and hides the rest", () => {
  const { qc, search, panel, visible, heading } = build();

  search("server");

  expect(visible("voice")).toBe(true);
  expect(visible("connection")).toBe(true);
  expect(visible("talk")).toBe(false);
  expect(visible("character")).toBe(false);
  expect(heading("voice")).toBe("Voice");
  expect(heading("connection")).toBe("Connection");
  expect(
    panel("connection")
      ?.querySelector('[data-key-prefix="chatkey"]')
      ?.classList.contains("is-match"),
  ).toBe(true);
  expect(
    panel("voice")?.querySelector('[data-ep-field="stt_base_url"]')?.classList.contains("is-match"),
  ).toBe(true);
  // A row without a match hides, and so does its group.
  const gaze = panel("movement")?.querySelector(".yui-gaze-switch")?.closest(".yui-row");
  expect(gaze?.hasAttribute("data-search-hidden")).toBe(true);
  expect(
    panel("movement")?.querySelector(".yui-tabgroup")?.hasAttribute("data-search-hidden"),
  ).toBe(true);
  expect(qc.el.querySelectorAll(".yui-quick__heading .yui-tabpanel__scope")).toHaveLength(0);
  qc.dispose();
});

it.each([
  ["en", "server needs"],
  ["ko", "서버가 필요로"],
])("finds a row by words of its sub-line in %s", (locale, query) => {
  setLocale(locale as "en" | "ko");
  const { qc, search, panel, visible } = build();

  search(query);

  expect(visible("connection")).toBe(true);
  expect(visible("movement")).toBe(false);
  const keyRow = panel("connection")?.querySelector('[data-key-prefix="chatkey"]');
  expect(keyRow?.classList.contains("is-match")).toBe(true);
  expect(keyRow?.hasAttribute("data-search-hidden")).toBe(false);
  qc.dispose();
});

it.each(["clear", "Escape"])("%s restores the selected tab, the rows and the folds", (how) => {
  const { qc, input, search, panel, visible } = build();
  search("cursor");
  expect(visible("movement")).toBe(true);

  if (how === "clear") search("");
  else
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

  expect(input.value).toBe("");
  expect(visible("talk")).toBe(true);
  expect(visible("movement")).toBe(false);
  expect(qc.el.querySelectorAll("[data-search-hidden]")).toHaveLength(0);
  expect(
    panel("movement")
      ?.querySelector(".yui-gaze-switch")
      ?.closest(".yui-row")
      ?.classList.contains("is-match"),
  ).toBe(false);
  qc.dispose();
});

it.each([
  ["Fillers while thinking", "voice", ".yui-filler summary"],
  ["Reset to front", "character", ".yui-viewpoint-reset"],
])("finds %s, which rides a row head", (query, tab, sel) => {
  const { qc, search, panel, visible } = build();

  search(query);

  expect(visible(tab)).toBe(true);
  expect(panel(tab)?.querySelector(sel)?.closest(".is-match")).not.toBeNull();
  qc.dispose();
});

it.each([
  ["Let her look at my screen", "connection"],
  ["Turn one off first", "character"],
])("skips the hidden line %s", (query, tab) => {
  const { qc, search, visible, empty } = build();

  search(query);

  expect(visible(tab)).toBe(false);
  expect(empty()?.textContent).toBe("No settings found. Try another word.");
  qc.dispose();
});

it("does not match a section for the reset in its head", () => {
  const activeHoursSettings = createActiveHoursSettings();
  activeHoursSettings.setSpans([{ start: "09:00", end: "10:00", pace: "normal" }]);
  const { qc, search, panel, visible, empty } = build({
    activeHoursSettings,
    basePaceSettings: createBasePaceSettings(),
  });
  expect(
    [
      ...(panel("talk")?.querySelectorAll<HTMLElement>(
        '.yui-hours__actions .yui-btn[data-variant="link"]',
      ) ?? []),
    ].map((b) => [b.textContent, b.hidden]),
  ).toEqual([["Reset to default", false]]);

  search("Reset to default");

  expect(visible("talk")).toBe(false);
  expect(empty()?.textContent).toBe("No settings found. Try another word.");
  qc.dispose();
});

it("does not find a row by the words of its hidden reason line", () => {
  const { qc, search, visible, empty } = build();

  search("Change transport");

  expect(visible("character")).toBe(false);
  expect(empty()?.textContent).toBe("No settings found. Try another word.");
  qc.dispose();
});

it("matches the cap reason only on the row that shows it", () => {
  localStorage.setItem(
    "yui.presets",
    JSON.stringify({
      active: "aaaa0001",
      list: ["aaaa0001", "bbbb0002", "cccc0003", "dddd0004", "eeee0005"].map((id, i) => ({
        id,
        name: ["natsume", "perlica", "shino", "klukai", "carlotta"][i],
      })),
    }),
  );
  localStorage.setItem(
    "yui.windows",
    JSON.stringify({ open: ["default", "bbbb0002", "cccc0003", "dddd0004"] }),
  );
  const { qc, search, panel, visible } = build();

  search("Turn one off first");

  expect(visible("character")).toBe(true);
  const matches = [...(panel("character")?.querySelectorAll(".is-match") ?? [])];
  expect(matches).toHaveLength(1);
  expect(matches[0].hasAttribute("data-search-hidden")).toBe(false);
  qc.dispose();
});

it("finds a chat field inside the closed Advanced and opens it", () => {
  const { qc, search, visible } = build();
  const hand = qc.el.querySelector<HTMLDetailsElement>(
    "#yui-panel-connection details.yui-tabadvanced__fold",
  );
  expect(hand?.open).toBe(false);

  search("Address");

  expect(visible("connection")).toBe(true);
  expect(hand?.open).toBe(true);
  expect(
    hand?.querySelector('[data-ep-field="chat_base_url"]')?.classList.contains("is-match"),
  ).toBe(true);
  qc.dispose();
});

it.each([
  ["TTS server URL", "voice", "connection"],
  ["STT server URL", "voice", "connection"],
])("finds %s under its tab, not another", (query, tab, other) => {
  const { qc, search, visible } = build();

  search(query);

  expect(visible(tab)).toBe(true);
  expect(visible(other)).toBe(false);
  qc.dispose();
});

it.each([
  "Quiet for a while",
  "Sit on Threads when they pile up",
  "Advanced",
])("finds the row titled %s", (query) => {
  const { qc, search, panel, visible } = build();

  search(query);

  expect(visible("talk")).toBe(true);
  expect(panel("talk")?.querySelector("details.is-match, details .is-match")).not.toBeNull();
  qc.dispose();
});

it("finds a row inside the closed Advanced of a tab and opens it", () => {
  const { qc, search, panel, visible } = build();
  const details = panel("talk")?.querySelector<HTMLDetailsElement>("details.yui-tabadvanced__fold");
  expect(details).toBeInstanceOf(HTMLDetailsElement);
  const row = document.createElement("div");
  row.className = "yui-row";
  row.innerHTML = '<div class="yui-row__label">Wait after a conversation</div>';
  act(() => {
    details!.append(row);
  });

  search("Wait after a conversation");

  expect(visible("talk")).toBe(true);
  expect(details?.open).toBe(true);
  expect(row.classList.contains("is-match")).toBe(true);
  qc.dispose();
});

it("says when nothing matches", () => {
  const { qc, search, empty, visible } = build();
  expect(empty()?.getAttribute("role")).toBe("status");
  expect(empty()?.hidden).toBe(false);
  expect(empty()?.textContent).toBe("");

  search("zzzz nothing");

  expect(empty()?.textContent).toBe("No settings found. Try another word.");
  for (const tab of ["talk", "voice", "character", "movement", "connection", "general"]) {
    expect(visible(tab)).toBe(false);
  }
  qc.dispose();
});

it("keeps a fold open when the query clears while focus is inside it", () => {
  const { qc, search } = build();
  const cell = qc.el.querySelector<HTMLButtonElement>(".yui-reaction-thresholds-wait-seg button")!;
  search("Long wait");
  act(() => cell.focus());

  search("");

  expect(cell.closest("details")?.open).toBe(true);
  qc.dispose();
});

it("opens the fold that holds a match and folds it again when the query clears", () => {
  const { qc, search } = build();
  const fold = qc.el.querySelector(".yui-reaction-thresholds-wait-seg")?.closest("details");
  expect(fold?.open).toBe(false);

  search("Long wait");
  expect(fold?.open).toBe(true);

  search("");
  expect(fold?.open).toBe(false);
  qc.dispose();
});
