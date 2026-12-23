import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../../styles.css";
import "./settings-window.css";
import { createBubbleDisplaySettings } from "../../../settings/appearance/bubble-display-settings";
import { setLocale } from "../../../ui/i18n";
import { createQuickControls } from "./quick-controls";
import { defaultQcArgs } from "./test-helpers";

let qc: ReturnType<typeof createQuickControls> | undefined;

beforeEach(() => {
  setLocale("en");
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
});

afterEach(() => {
  qc?.dispose();
  qc = undefined;
});

it("lays the six tabs in one row at the 507px panel of the minimum settings window", async () => {
  qc = createQuickControls(defaultQcArgs(document.querySelector<HTMLElement>("#app")!));
  qc.open({ page: "talk" });
  await page.viewport(507, 680);
  const tabs = [...qc.el.querySelectorAll<HTMLElement>(".yui-tabs__tab")];
  expect(tabs).toHaveLength(6);
  expect(new Set(tabs.map((tab) => Math.round(tab.getBoundingClientRect().top))).size).toBe(1);
  expect(qc.el.querySelector<HTMLElement>(".yui-tabs")!.scrollWidth).toBeLessThanOrEqual(
    qc.el.querySelector<HTMLElement>(".yui-tabs")!.clientWidth,
  );
});

it("keeps No agent yet within the 507px narrow panel without horizontal overflow", async () => {
  await page.viewport(507, 680);
  qc = createQuickControls(defaultQcArgs(document.querySelector<HTMLElement>("#app")!));
  qc.open({ page: "connection" });
  await document.fonts.ready;

  const panel = qc.el.querySelector<HTMLElement>("#yui-panel-connection")!;
  const radios = [...qc.el.querySelectorAll<HTMLElement>('[role="radio"]')];
  radios.find((r) => r.textContent === "No agent yet")!.click();
  await expect
    .poll(() => qc?.el.textContent?.includes("We strongly recommend using an agent"))
    .toBe(true);

  expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  expect(qc.el.scrollWidth).toBeLessThanOrEqual(qc.el.clientWidth);
});

it("lays out the Listening page Bubble display radio group cleanly at 400x600 without overflow", async () => {
  await page.viewport(400, 600);
  const bubbleDisplaySettings = createBubbleDisplaySettings();
  qc = createQuickControls({
    ...defaultQcArgs(document.querySelector<HTMLElement>("#app")!),
    bubbleDisplaySettings,
  });
  qc.open({ page: "voice" });
  await document.fonts.ready;

  const panel = qc.el.querySelector<HTMLElement>("#yui-panel-voice")!;
  const group = panel.querySelector<HTMLElement>('.yui-bubble-display [role="radiogroup"]')!;
  const radios = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  expect(radios).toHaveLength(3);
  expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  for (const radio of radios) {
    const rect = radio.getBoundingClientRect();
    expect(rect.width).toBeGreaterThan(200);
    expect(rect.height).toBeGreaterThan(40);
  }
});
