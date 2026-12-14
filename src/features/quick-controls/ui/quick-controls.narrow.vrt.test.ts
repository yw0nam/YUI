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

it("drops the rail to icons at the 507px panel of the minimum settings window", async () => {
  qc = createQuickControls(defaultQcArgs(document.querySelector<HTMLElement>("#app")!));
  qc.open({ page: "react" });
  await page.viewport(507, 680);
  expect(document.querySelector<HTMLElement>(".yui-rail")!.getBoundingClientRect().width).toBe(48);
  expect(getComputedStyle(document.querySelector(".yui-search__input")!).display).toBe("none");
});

it("keeps No agent yet and Option C post-connect within the 507px narrow panel without horizontal overflow", async () => {
  await page.viewport(507, 680);
  qc = createQuickControls({
    ...defaultQcArgs(document.querySelector<HTMLElement>("#app")!),
    getFetch: async () => async () =>
      new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 }),
  });
  qc.open({ page: "conn" });
  await document.fonts.ready;

  const panel = qc.el.querySelector<HTMLElement>("#yui-panel-conn")!;
  const radios = [...qc.el.querySelectorAll<HTMLElement>('[role="radio"]')];
  radios.find((r) => r.textContent === "No agent yet")!.click();
  await expect
    .poll(() => qc?.el.textContent?.includes("We strongly recommend using an agent"))
    .toBe(true);

  expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  expect(qc.el.scrollWidth).toBeLessThanOrEqual(qc.el.clientWidth);

  const openFreeBtn = [...qc.el.querySelectorAll<HTMLButtonElement>("button.yui-link-btn")].find(
    (b) => b.textContent === "If you don't want an agent, start with a free Gemini key",
  )!;
  openFreeBtn.click();
  await expect.poll(() => qc?.el.querySelector("#yui-start-key") !== null).toBe(true);

  const keyInput = qc.el.querySelector<HTMLInputElement>("#yui-start-key")!;
  keyInput.value = "AIza-narrow-vrt";
  const connectBtn = [...qc.el.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent === "Connect",
  )!;
  connectBtn.click();

  await expect
    .poll(() => qc?.el.textContent?.includes("She starts conversations on her own"))
    .toBe(true);
  await new Promise(requestAnimationFrame);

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
  qc.open({ page: "listening" });
  await document.fonts.ready;

  const panel = qc.el.querySelector<HTMLElement>("#yui-panel-listening")!;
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
