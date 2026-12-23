// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createActiveHoursSettings } from "../../../../settings/active-hours/active-hours-settings";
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
  // The seeded storage stays out of the later cases.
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
    input.value = q;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const tab = (page: string) => qc.el.querySelector<HTMLElement>(`#yui-tab-${page}`)!;
  const count = (page: string) => {
    const badge = tab(page).querySelector<HTMLElement>(".yui-tab__count")!;
    return badge.hidden ? null : badge.textContent;
  };
  const gazeRow = () => qc.el.querySelector(".yui-gaze-switch")!.closest(".yui-row")!;
  return { qc, input, search, tab, count, gazeRow };
}

it.each([
  ["en", "mouse CURSOR"],
  ["ko", "마우스 커서"],
])("finds a row by words of its sub-line in %s and counts matches per page", (locale, query) => {
  setLocale(locale as "en" | "ko");
  const { qc, search, tab, count, gazeRow } = build();

  search(query);

  expect(count("motion")).toBe("1");
  expect(gazeRow().classList.contains("is-match")).toBe(true);
  expect(count("perms")).toBe("0");
  expect(tab("perms").classList.contains("is-dim")).toBe(true);
  expect(tab("motion").classList.contains("is-dim")).toBe(false);
  qc.dispose();
});

it.each(["clear", "Escape"])("%s restores the rail and the rows", (how) => {
  const { qc, input, search, tab, count, gazeRow } = build();
  search("cursor");

  if (how === "clear") search("");
  else input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

  expect(input.value).toBe("");
  expect([count("motion"), count("perms")]).toEqual([null, null]);
  expect(tab("perms").classList.contains("is-dim")).toBe(false);
  expect(gazeRow().classList.contains("is-match")).toBe(false);
  qc.dispose();
});

it.each([
  ["Use interjections", "voice", ".yui-filler .yui-sec__head"],
  ["Reset to front", "body", ".yui-viewpoint-reset"],
])("finds %s, which rides a section head", (query, page, sel) => {
  const { qc, search, count } = build();

  search(query);

  expect(count(page)).toBe("1");
  expect(qc.el.querySelector(sel)!.closest(".is-match")).not.toBeNull();
  qc.dispose();
});

it.each([
  ["backend picks the model", "conn"],
  ["Turn one off first", "together"],
])("skips the hidden reason line %s", (query, page) => {
  const { qc, search, count } = build();

  search(query);

  expect(count(page)).toBe("0");
  qc.dispose();
});

it("does not count a section for the reset in its head", () => {
  const activeHoursSettings = createActiveHoursSettings();
  activeHoursSettings.setSpans([{ start: "09:00", end: "10:00", pace: "normal" }]);
  const { qc, search, count } = build({ activeHoursSettings });
  expect(
    [...qc.el.querySelectorAll<HTMLElement>(".yui-hours .yui-sec__head .yui-btn")].map((b) => [
      b.textContent,
      b.hidden,
    ]),
  ).toEqual([["Reset to default", false]]);

  search("Reset to default");

  expect(count("persona")).toBe("0");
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
  const { qc, search, count } = build();

  search("Turn one off first");

  expect(count("together")).toBe("1");
  qc.dispose();
});

it("finds a chat field inside the closed Set it by hand disclosure and opens it", () => {
  const { qc, search, count } = build();
  const hand = qc.el.querySelector<HTMLDetailsElement>("#yui-panel-conn details.yui-conn-hand");
  expect(hand?.open).toBe(false);

  search("Chat server URL");

  expect(count("conn")).toBe("1");
  expect(hand?.open).toBe(true);
  expect(
    hand?.querySelector('[data-ep-field="chat_base_url"]')?.classList.contains("is-match"),
  ).toBe(true);
  qc.dispose();
});

it.each([
  ["TTS server URL", "voice"],
  ["STT server URL", "listening"],
])("counts the %s field under %s, not Connection", (query, page) => {
  const { qc, search, count } = build();

  search(query);

  expect(count(page)).toBe("1");
  expect(count("conn")).toBe("0");
  qc.dispose();
});

it.each(["Check-ins", "When she steps in", "Advanced"])("finds the fold titled %s", (query) => {
  const { qc, search, count } = build();

  search(query);

  expect(count("react")).toBe("1");
  qc.dispose();
});

it("keeps a fold open when the query clears while focus is inside it", () => {
  const { qc, search } = build();
  const cell = qc.el.querySelector<HTMLButtonElement>(".yui-reaction-thresholds-wait-seg button")!;
  search("Long wait");
  cell.focus();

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
