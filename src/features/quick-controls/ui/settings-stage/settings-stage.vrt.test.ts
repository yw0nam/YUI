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
  delete document.documentElement.dataset.theme;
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

it("keeps a 373 x 560 stage spot and a 507px panel at the 880 x 640 minimum, the long name ellipsized inside the plate", async () => {
  const { app, column, panel } = await mount();

  const name = app.querySelector<HTMLElement>(".yui-settings-stage__name")!;
  const plate = app.querySelector<HTMLElement>(".yui-settings-stage__plate");
  expect(measure(column, panel)).toEqual([373, 560, 507]);
  expect(plate).not.toBeNull();
  expect(plate!.getBoundingClientRect().right).toBeLessThanOrEqual(361);
  expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
});

it.each([
  ["dawn", "room-day", "oklch(0.981 0.011 55)"],
  ["hearth", "room-night", "oklch(0.268 0.04 303)"],
])("draws the %s room 34px under the panel's rounded edge", async (theme, picture, panelColour) => {
  document.documentElement.dataset.theme = theme;
  const { column, panel } = await mount();

  const room = getComputedStyle(column, "::before");
  const edge = getComputedStyle(panel);
  expect([room.width, room.height]).toEqual(["407px", "640px"]);
  expect(room.backgroundImage).toContain(picture);
  expect(edge.borderTopLeftRadius).toBe("20px");
  expect(edge.backgroundColor).toBe(panelColour);
  expect(document.elementFromPoint(390, 320)).toBe(panel);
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
  ["en", 1160, 680],
  ["ko", 1160, 680],
  ["ja", 1160, 680],
  ["en", 880, 640],
  ["ko", 880, 640],
  ["ja", 880, 640],
] as const)("keeps the plate under the stage spot at text scale 1.4 in %s at %d x %d, its state and Mood uncut, and opens the reason to the right of the foot over the panel", async (locale, width, height) => {
  setLocale(locale);
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  await page.viewport(width, height);
  const { app } = await mount(makeMood(REASON_80));

  const foot = app.querySelector<HTMLElement>(".yui-settings-stage__foot")!;
  const button = app.querySelector<HTMLButtonElement>(".yui-settings-stage__mood")!;
  const footRect = foot.getBoundingClientRect();
  const plate = app.querySelector(".yui-settings-stage__plate");
  expect(Math.round(footRect.height)).toBe(80);
  expect(plate).not.toBeNull();
  const plateRect = plate!.getBoundingClientRect();
  expect(plateRect.top).toBeGreaterThanOrEqual(footRect.top + 4);
  expect(plateRect.bottom).toBeLessThanOrEqual(footRect.bottom - 4);
  for (const part of app.querySelectorAll(
    ".yui-settings-stage__meta, .yui-settings-stage__mood-label",
  )) {
    expect(part.scrollWidth).toBeLessThanOrEqual(part.clientWidth);
  }

  button.click();
  await expect.poll(() => document.querySelector<HTMLElement>('[role="dialog"]')).not.toBeNull();
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  await expect
    .poll(() => dialog.getBoundingClientRect().left)
    .toBeGreaterThanOrEqual(footRect.right);
  const popRect = dialog.getBoundingClientRect();
  expect(popRect.right).toBeLessThanOrEqual(width);
  expect(popRect.top).toBeGreaterThanOrEqual(0);
  expect(popRect.bottom).toBeLessThanOrEqual(height);
  expect(dialog.textContent).toContain(REASON_80);
});
