// The tab bar, measured in WebKit with the real stylesheets: no label is cut in en, ko or ja at
// 507 px and 760 px, from 100 % to 140 % text, and the narrow large-text panel stands in two rows of three.

import { act } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../../styles.css";
import "./settings-window.css";
import { createTextSizeSettings } from "../../../settings/appearance/text-size-settings";
import { type Locale, setLocale } from "../../../ui/i18n";
import { createQuickControls } from "./quick-controls";
import { defaultQcArgs } from "./test-helpers";

let qc: ReturnType<typeof createQuickControls> | undefined;

const NAMES: Record<Locale, string[]> = {
  en: ["Talk first", "Voice", "Character", "Movement", "Connection", "General"],
  ko: ["말 걸기", "목소리", "캐릭터", "움직임", "연결", "일반"],
  ja: ["話しかけ", "声", "キャラクター", "動き", "接続", "一般"],
};

beforeEach(() => {
  setLocale("en");
  localStorage.clear();
  document.documentElement.style.removeProperty("--yui-text-scale");
  document.body.innerHTML = '<div id="app"></div>';
});

afterEach(() => {
  qc?.dispose();
  qc = undefined;
  document.documentElement.style.removeProperty("--yui-text-scale");
  setLocale("en");
  localStorage.clear();
});

function mount(scale: 1 | 1.4, locale: Locale) {
  setLocale(locale);
  document.documentElement.style.setProperty("--yui-text-scale", String(scale));
  const textSizeSettings = createTextSizeSettings();
  textSizeSettings.setScale(scale);
  const app = document.querySelector<HTMLElement>("#app")!;
  qc = createQuickControls({
    ...defaultQcArgs(app),
    textSizeSettings,
  });
  qc.open();
  return qc;
}

it("shows exactly one tab panel at rest", async () => {
  await page.viewport(760, 680);
  const qc = mount(1, "en");
  await document.fonts.ready;

  const shown = [...qc.el.querySelectorAll<HTMLElement>(".yui-tabpanel")]
    .filter((panel) => getComputedStyle(panel).display !== "none")
    .map((panel) => panel.id);
  expect(shown).toEqual(["yui-panel-talk"]);
});

it.each([
  "en",
  "ko",
  "ja",
] as const)("keeps every label whole in one row at 507 px and 100 %% text in %s", async (locale) => {
  await page.viewport(507, 680);
  const qc = mount(1, locale);
  await document.fonts.ready;

  const tabs = [...qc.el.querySelectorAll<HTMLButtonElement>(".yui-tabs__tab")];
  expect(tabs.map((tab) => tab.querySelector(".yui-tabs__label")?.textContent)).toEqual(
    NAMES[locale],
  );
  const tops = new Set(tabs.map((tab) => Math.round(tab.getBoundingClientRect().top)));
  expect(tops.size).toBe(1);
  for (const tab of tabs) {
    const rect = tab.getBoundingClientRect();
    const label = tab.querySelector<HTMLElement>(".yui-tabs__label")!;
    const labelRect = label.getBoundingClientRect();
    expect(tab.scrollWidth).toBeLessThanOrEqual(tab.clientWidth);
    expect(labelRect.left).toBeGreaterThanOrEqual(rect.left - 0.5);
    expect(labelRect.right).toBeLessThanOrEqual(rect.right + 0.5);
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    expect(tab.querySelector("svg")!.getBoundingClientRect().width).toBe(26);
  }
  expect(qc.el.querySelector<HTMLElement>(".yui-tabs")!.scrollWidth).toBeLessThanOrEqual(
    qc.el.querySelector<HTMLElement>(".yui-tabs")!.clientWidth,
  );
});

it.each([
  "en",
  "ko",
  "ja",
] as const)("stands the tabs in two rows of three at 507 px and 140 %% text in %s", async (locale) => {
  await page.viewport(507, 680);
  const qc = mount(1.4, locale);
  await document.fonts.ready;

  const tabs = [...qc.el.querySelectorAll<HTMLButtonElement>(".yui-tabs__tab")];
  expect(tabs).toHaveLength(6);
  expect(qc.el.dataset.textScale).toBe("1.4");
  const rows = new Map<number, HTMLButtonElement[]>();
  for (const tab of tabs) {
    const top = Math.round(tab.getBoundingClientRect().top);
    rows.set(top, [...(rows.get(top) ?? []), tab]);
  }
  expect([...rows.values()].map((row) => row.length)).toEqual([3, 3]);
  for (const tab of tabs) {
    const rect = tab.getBoundingClientRect();
    const label = tab.querySelector<HTMLElement>(".yui-tabs__label")!;
    const labelRect = label.getBoundingClientRect();
    expect(tab.scrollWidth).toBeLessThanOrEqual(tab.clientWidth);
    expect(labelRect.left).toBeGreaterThanOrEqual(rect.left - 0.5);
    expect(labelRect.right).toBeLessThanOrEqual(rect.right + 0.5);
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    expect(tab.querySelector("svg")!.getBoundingClientRect().width).toBe(20);
  }
  expect(qc.el.querySelector<HTMLElement>(".yui-tabs")!.scrollWidth).toBeLessThanOrEqual(
    qc.el.querySelector<HTMLElement>(".yui-tabs")!.clientWidth,
  );
});

it.each([
  [1, "100 %"],
  [1.4, "140 %"],
] as const)("keeps every label whole in one row at 760 px and %s text in en, ko and ja", async (scale, _label) => {
  await page.viewport(760, 680);
  for (const locale of ["en", "ko", "ja"] as const) {
    act(() => qc?.dispose());
    qc = undefined;
    const qcNow = mount(scale, locale);
    await document.fonts.ready;

    const tabs = [...qcNow.el.querySelectorAll<HTMLButtonElement>(".yui-tabs__tab")];
    expect(new Set(tabs.map((tab) => Math.round(tab.getBoundingClientRect().top))).size).toBe(1);
    for (const tab of tabs) {
      const rect = tab.getBoundingClientRect();
      const label = tab.querySelector<HTMLElement>(".yui-tabs__label")!;
      const labelRect = label.getBoundingClientRect();
      expect(tab.scrollWidth).toBeLessThanOrEqual(tab.clientWidth);
      expect(labelRect.left).toBeGreaterThanOrEqual(rect.left - 0.5);
      expect(labelRect.right).toBeLessThanOrEqual(rect.right + 0.5);
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
      expect(tab.querySelector("svg")!.getBoundingClientRect().width).toBe(26);
    }
    expect(qcNow.el.querySelector<HTMLElement>(".yui-tabs")!.scrollWidth).toBeLessThanOrEqual(
      qcNow.el.querySelector<HTMLElement>(".yui-tabs")!.clientWidth,
    );
    act(() => qcNow.dispose());
    qc = undefined;
  }
});
