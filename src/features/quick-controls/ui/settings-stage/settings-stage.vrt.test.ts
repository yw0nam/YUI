// The stage beside the panel, measured with the real stylesheets in WebKit at the settings window's sizes.
import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../../../styles.css";
import "../settings-window.css";
import { createActiveMood } from "../../../../settings/mood/active-mood";
import { createMoodStore } from "../../../../settings/mood/mood-store";
import { createFlagSettings } from "../../../../settings/persisted-store";
import { createPetWindows } from "../../../../settings/preset/pet-windows";
import { createPresetRegistry } from "../../../../settings/preset/preset-registry";
import { setLocale } from "../../../../ui/i18n";
import { createSettingsStage } from "./settings-stage";
import type { MoodReader } from "./stage-foot";

const NAME = "Yui of the very long character name that cannot fit";
const REASON_80 =
  "Finished every review comment before lunch and the whole test suite turned green";
let stage: { dispose(): void } | undefined;

beforeEach(async () => {
  setLocale("en");
  document.documentElement.style.removeProperty("--yui-text-scale");
  localStorage.setItem(
    "yui.presets",
    JSON.stringify({ active: "default", list: [{ id: "default", name: NAME }] }),
  );
  document.body.innerHTML = '<div id="app"></div>';
  await page.viewport(880, 640);
});

afterEach(() => {
  stage?.dispose();
  stage = undefined;
  document.documentElement.style.removeProperty("--yui-text-scale");
  setLocale("en");
  localStorage.clear();
});

/** Mounts the stage beside a panel at the current viewport; returns the app, stage and panel. */
async function mount(mood?: MoodReader) {
  const app = document.querySelector<HTMLElement>("#app")!;
  stage = createSettingsStage({
    mount: app,
    presetRegistry: createPresetRegistry(),
    petWindows: createPetWindows(),
    boundId: null,
    onSettingsChanged: () => () => {},
    mood,
  });
  const panel = app.appendChild(document.createElement("div"));
  panel.className = "yui-settings-panel";
  await expect.poll(() => app.querySelector(".yui-settings-stage__name")?.textContent).toBe(NAME);
  return { app, column: app.querySelector<HTMLElement>(".yui-settings-stage")!, panel };
}

function makeMood(reason: string): MoodReader {
  const store = createMoodStore();
  const moodSwitch = createFlagSettings(true);
  store.set({ emotion_id: "embarrassed", intensity: "low", reason }, Date.now());
  return createActiveMood({
    store,
    enabled: () => moodSwitch.get().enabled,
    subscribeEnabled: moodSwitch.subscribe,
  });
}

/** The stage column's width, its stage spot's height and the panel's width. */
const measure = (column: HTMLElement, panel: HTMLElement): number[] => [
  column.getBoundingClientRect().width,
  Number.parseFloat(getComputedStyle(column).paddingTop),
  panel.getBoundingClientRect().width,
];

it("keeps a 373 x 560 stage spot and a 507px panel at the 880 x 640 minimum, the long name ellipsized on one line with the state", async () => {
  const { app, column, panel } = await mount();

  const name = app.querySelector<HTMLElement>(".yui-settings-stage__name")!;
  const meta = app.querySelector<HTMLElement>(".yui-settings-stage__meta")!;
  expect(measure(column, panel)).toEqual([373, 560, 507]);
  expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
  expect(meta.getBoundingClientRect().top).toBeLessThan(name.getBoundingClientRect().bottom);
});

it.each([
  // The default window keeps the 400 x 600 stage spot.
  [1160, 680, [400, 600, 760]],
  // Tall enough for more than 900: the cap.
  [1160, 1020, [600, 900, 560]],
  // The panel's 480px binds the stage spot's width before the foot binds its height.
  [900, 1000, [420, 630, 480]],
])("follows a resize to %d x %d with the largest 2:3 stage spot that fits, the panel at least 480px", async (width, height, sizes) => {
  const { column, panel } = await mount();

  await page.viewport(width, height);

  await expect.poll(() => measure(column, panel)).toEqual(sizes);
});

it.each([
  "en",
  "ko",
  "ja",
] as const)("keeps >= 4px headroom at 140%% text in %s at 1160 x 680 and opens the reason popover to the right of the foot over the panel", async (locale) => {
  setLocale(locale);
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  await page.viewport(1160, 680);
  const { app } = await mount(makeMood(REASON_80));

  const foot = app.querySelector<HTMLElement>(".yui-settings-stage__foot")!;
  const button = app.querySelector<HTMLButtonElement>(".yui-settings-stage__mood")!;
  const footRect = foot.getBoundingClientRect();
  const btnRect = button.getBoundingClientRect();
  expect(Math.round(footRect.height)).toBe(80);
  expect(footRect.bottom - btnRect.bottom).toBeGreaterThanOrEqual(4);
  expect(foot.scrollWidth).toBeLessThanOrEqual(foot.clientWidth + 1);

  button.click();
  await expect.poll(() => document.querySelector<HTMLElement>('[role="dialog"]')).not.toBeNull();
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  await expect
    .poll(() => dialog.getBoundingClientRect().left)
    .toBeGreaterThanOrEqual(footRect.right);
  const popRect = dialog.getBoundingClientRect();
  expect(popRect.right).toBeLessThanOrEqual(1160);
  expect(popRect.top).toBeGreaterThanOrEqual(0);
  expect(popRect.bottom).toBeLessThanOrEqual(680);
  expect(dialog.textContent).toContain(REASON_80);
});

it("folds the foot to two lines at 880 x 640 and opens the reason popover to the right of the foot inside the panel", async () => {
  const { app } = await mount(makeMood(REASON_80));

  const foot = app.querySelector<HTMLElement>(".yui-settings-stage__foot")!;
  const name = app.querySelector<HTMLElement>(".yui-settings-stage__name")!;
  const meta = app.querySelector<HTMLElement>(".yui-settings-stage__meta")!;
  const button = app.querySelector<HTMLButtonElement>(".yui-settings-stage__mood")!;
  const footRect = foot.getBoundingClientRect();
  const nameRect = name.getBoundingClientRect();
  const metaRect = meta.getBoundingClientRect();
  const btnRect = button.getBoundingClientRect();
  expect(Math.round(footRect.height)).toBe(80);
  expect(metaRect.top).toBeLessThan(nameRect.bottom);
  expect(btnRect.top).toBeGreaterThanOrEqual(nameRect.bottom);
  expect(foot.scrollWidth).toBeLessThanOrEqual(foot.clientWidth + 1);

  button.click();
  await expect.poll(() => document.querySelector<HTMLElement>('[role="dialog"]')).not.toBeNull();
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  await expect
    .poll(() => dialog.getBoundingClientRect().left)
    .toBeGreaterThanOrEqual(footRect.right);
  const popRect = dialog.getBoundingClientRect();
  expect(popRect.right).toBeLessThanOrEqual(880);
  expect(popRect.top).toBeGreaterThanOrEqual(0);
  expect(popRect.bottom).toBeLessThanOrEqual(640);
});
