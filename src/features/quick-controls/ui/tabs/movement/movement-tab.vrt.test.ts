// The Movement tab in WebKit at 880x640 and 140% text: its rows open and Advanced open,
// with no cut label and no horizontal overflow in en, ko and ja.

import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../../../../styles.css";
import "../../settings-window.css";
import { createBubbleDisplaySettings } from "../../../../../settings/appearance/bubble-display-settings";
import { createTextSizeSettings } from "../../../../../settings/appearance/text-size-settings";
import { createFlagSettings } from "../../../../../settings/persisted-store";
import { type Locale, setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";

let qc: ReturnType<typeof createQuickControls> | undefined;

beforeEach(() => {
  localStorage.clear();
  document.documentElement.style.removeProperty("--yui-text-scale");
  document.body.innerHTML = '<div id="app"></div>';
});

afterEach(() => {
  qc?.dispose();
  qc = undefined;
  document.documentElement.style.removeProperty("--yui-text-scale");
  document.body.innerHTML = "";
  localStorage.clear();
  setLocale("en");
});

function mount(locale: Locale) {
  setLocale(locale);
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  const textSizeSettings = createTextSizeSettings();
  textSizeSettings.setScale(1.4);
  const app = document.querySelector<HTMLElement>("#app")!;
  const stage = app.appendChild(document.createElement("div"));
  stage.style.cssText = "flex:0 0 373px;height:100%";
  const host = app.appendChild(document.createElement("div"));
  host.className = "yui-settings-panel";
  qc = createQuickControls({
    ...defaultQcArgs(host),
    textSizeSettings,
    windows: true,
    bubbleDisplaySettings: createBubbleDisplaySettings(),
    gazeSettings: createFlagSettings(true),
    climbSettings: createFlagSettings(true),
    fallSettings: createFlagSettings(true),
    entranceSettings: createFlagSettings(true),
    toolPanelsSettings: createFlagSettings(true),
    reactionMarksSettings: createFlagSettings(true),
    listOpenApps: async () => ["OBS Studio"],
  });
  qc.open({ page: "movement" });
  return qc;
}

function labelsAndOverflow(root: HTMLElement, panel: HTMLElement): string[] {
  const problems: string[] = [];
  const box = panel.getBoundingClientRect();
  if (panel.scrollWidth > panel.clientWidth + 1) {
    problems.push(`panel scrollWidth ${panel.scrollWidth} > ${panel.clientWidth}`);
  }
  const labels = root.querySelectorAll<HTMLElement>(
    ".yui-row__label, .yui-disclosure-row__value, .yui-tabgroup__title, .yui-seg__btn, .yui-btn, .yui-tabs__label, .yui-tabs__tab",
  );
  for (const el of labels) {
    if (el.closest("[hidden]")) continue;
    if (el.scrollWidth > el.clientWidth + 1) {
      problems.push(`cut ${el.className}: ${el.textContent}`);
    }
  }
  for (const el of panel.querySelectorAll<HTMLElement>("*")) {
    if (el.getAttribute("aria-hidden") === "true" || el.closest("[hidden]")) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (rect.right > box.right + 0.5 || rect.left < box.left - 0.5) {
      problems.push(
        `overflow ${el.tagName}.${el.getAttribute("class")}: ${Math.round(rect.left)}..${Math.round(rect.right)} ${el.outerHTML.slice(0, 60)}`,
      );
    }
  }
  return problems;
}

it.each([
  "en",
  "ko",
  "ja",
] as const)("keeps the Movement rows whole without overflow at 880x640 and 140%% text in %s", async (locale) => {
  await page.viewport(880, 640);
  const mounted = mount(locale);
  await document.fonts.ready;
  const panel = mounted.el.querySelector<HTMLElement>("#yui-panel-movement")!;
  expect(panel.querySelectorAll(".yui-disclosure-row")).toHaveLength(1);
  expect(mounted.el.querySelectorAll(".yui-tabs__tab")).toHaveLength(6);

  for (const summary of panel.querySelectorAll<HTMLElement>(
    ".yui-disclosure-row > details > summary",
  )) {
    summary.click();
  }
  const advanced = panel.querySelector<HTMLDetailsElement>("details.yui-tabadvanced__fold")!;
  advanced.open = true;
  await document.fonts.ready;

  expect(labelsAndOverflow(mounted.el, panel)).toEqual([]);
});
