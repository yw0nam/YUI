// The Talk first tab in WebKit at 880x640 and 140% text: every row open and Advanced open,
// with no cut label and no horizontal overflow in en, ko and ja.

import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../../../../styles.css";
import "../../settings-window.css";
import { createActiveHoursSettings } from "../../../../../settings/active-hours/active-hours-settings";
import { createBasePaceSettings } from "../../../../../settings/active-hours/base-pace-settings";
import { createTextSizeSettings } from "../../../../../settings/appearance/text-size-settings";
import { createAgentNotifySettings } from "../../../../../settings/backend/agent-notify-settings";
import { createGuardrailsSettings } from "../../../../../settings/backend/guardrails-settings";
import { createWorkflowSettings } from "../../../../../settings/backend/workflow-settings";
import { createScreenKnobSettings } from "../../../../../settings/capture/screen-settings";
import { createProactiveSettings } from "../../../../../settings/cues/proactive-settings";
import { createScheduleSettings } from "../../../../../settings/cues/schedule-settings";
import { createFlagSettings } from "../../../../../settings/persisted-store";
import {
  createPresenceStore,
  createProactiveGapStore,
} from "../../../../../settings/settings-stores";
import { createThreadReactionThresholdsSettings } from "../../../../../settings/threads/thread-reaction-thresholds-settings";
import { createThreadTurnsSettings } from "../../../../../settings/threads/thread-turns-settings";
import { type Locale, setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";

const memoryValueStorage = () => {
  let value: { value: number } | null = null;
  return {
    load: () => value,
    save: (next: { value: number }) => {
      value = next;
    },
  };
};

let qc: ReturnType<typeof createQuickControls> | undefined;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(
    "yui.presets",
    JSON.stringify({ active: "mio", list: [{ id: "mio", name: "Mio" }] }),
  );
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
    basePaceSettings: createBasePaceSettings(),
    activeHoursSettings: createActiveHoursSettings({
      storage: { load: () => null, save() {} },
    }),
    scheduleSettings: createScheduleSettings({ locale: "en" }),
    proactiveSettings: createProactiveSettings({ locale: "en" }),
    screenSettings: createFlagSettings(true),
    screenKnobSettings: createScreenKnobSettings(),
    getScreenDefaults: () => ({
      prev_dwell_ms: 600_000,
      settle_ms: 90_000,
      long_session_ms: 2_700_000,
    }),
    agentNotifySettings: createAgentNotifySettings(),
    threadTurnsSettings: createThreadTurnsSettings(),
    threadReactionsSettings: createFlagSettings(true),
    threadReactionThresholdsSettings: createThreadReactionThresholdsSettings(),
    proactiveGapSettings: createProactiveGapStore(memoryValueStorage()),
    presenceSettings: createPresenceStore(memoryValueStorage()),
    rateLimitSettings: createGuardrailsSettings(),
    getRateLimitDefaults: () => ({ tier2_max: 24, urgent_max: 120, addressed_chain_max: 2 }),
    workflowSettings: createWorkflowSettings(),
  });
  qc.open({ page: "talk" });
  return qc;
}

function labelsAndOverflow(root: HTMLElement, panel: HTMLElement): string[] {
  const problems: string[] = [];
  const box = panel.getBoundingClientRect();
  if (panel.scrollWidth > panel.clientWidth + 1) {
    problems.push(`panel scrollWidth ${panel.scrollWidth} > ${panel.clientWidth}`);
  }
  const labels = root.querySelectorAll<HTMLElement>(
    ".yui-row__label, .yui-disclosure-row__value, .yui-tabgroup__title, .yui-seg__btn, .yui-btn, .yui-cue__name, .yui-tabs__label, .yui-tabs__tab",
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
] as const)("keeps the Talk rows whole without overflow at 880x640 and 140%% text in %s", async (locale) => {
  await page.viewport(880, 640);
  const mounted = mount(locale);
  await document.fonts.ready;
  const panel = mounted.el.querySelector<HTMLElement>("#yui-panel-talk")!;
  expect(panel.querySelectorAll(".yui-disclosure-row")).toHaveLength(8);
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
