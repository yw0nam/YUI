// Wrapped 429 rate-limit notice on the status label, measured with real stylesheets in WebKit at 400x600.
import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../styles.css";
import { createScreenshotSettings } from "../../settings/capture/screenshot-settings";
import { createFlagSettings } from "../../settings/persisted-store";
import { setLocale } from "../i18n";
import { createStatusLabel } from "./status-label";
import { createTurnNotice } from "./turn-notice";
import { createVoiceInputStatus } from "./voice-input-status";

const disposers: (() => void)[] = [];

beforeEach(async () => {
  setLocale("en");
  document.body.innerHTML =
    '<div id="app"><div class="yui-root"><div class="yui-stage"></div></div></div>';
  await page.viewport(400, 600);
});

afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
  document.documentElement.style.removeProperty("--yui-text-scale");
});

async function settle(): Promise<void> {
  await document.fonts.ready;
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
}

it.each([
  ["bare typed notice", false],
  ["with capture active", true],
] as const)("wraps the 429 Stop starting notice cleanly in a 400px window (%s)", async (_name, capture) => {
  const mount = document.querySelector<HTMLElement>(".yui-root")!;
  const settings = createScreenshotSettings();
  settings.setEnabled(capture);
  const voice = createVoiceInputStatus();
  const notice = createTurnNotice();
  const statusLabel = createStatusLabel({
    mount,
    settings,
    voice,
    notice,
    onOpenSettings() {},
  });
  disposers.push(
    () => statusLabel.dispose(),
    () => notice.dispose(),
  );

  notice.show({
    message: "Usage limit reached · try again later",
    action: { label: "Stop starting conversations", onClick() {} },
    wrap: true,
  });
  await settle();

  const root = statusLabel.el;
  const label = root.querySelector<HTMLElement>(".yui-status__label")!;
  const action = root.querySelector<HTMLElement>(".yui-status__action")!;
  const rootRect = root.getBoundingClientRect();
  const labelRect = label.getBoundingClientRect();
  const actionRect = action.getBoundingClientRect();

  expect(root.dataset.wrap).toBe("true");
  expect(rootRect.left).toBeGreaterThanOrEqual(0);
  expect(rootRect.right).toBeLessThanOrEqual(400);
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
  expect(rootRect.height).toBeGreaterThan(32);
  expect(actionRect.top).toBeGreaterThanOrEqual(labelRect.bottom - 4);
  expect(actionRect.right).toBeLessThanOrEqual(rootRect.right);
  expect(rootRect.right - actionRect.right).toBeLessThanOrEqual(24);
  expect(actionRect.left).toBeGreaterThan(labelRect.left);
});

it.each([
  "en",
  "ko",
  "ja",
] as const)("keeps Click-through whole and never clips listening text at 140% in %s inside 400px", async (locale) => {
  setLocale(locale);
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  const mount = document.querySelector<HTMLElement>(".yui-root")!;
  const voice = createVoiceInputStatus();
  const clickThrough = createFlagSettings(false);
  const statusLabel = createStatusLabel({ mount, voice, clickThrough });
  disposers.push(
    () => statusLabel.dispose(),
    () => clickThrough.dispose(),
  );

  voice.set("listening");
  clickThrough.setEnabled(true);
  await settle();

  const root = statusLabel.el;
  const label = root.querySelector<HTMLElement>(".yui-status__label")!;
  const mic = root.querySelector<HTMLElement>(".yui-status__voice")!;
  const dot = root.querySelector<HTMLElement>(".yui-status__dot")!;
  const ptLabel = root.querySelector<HTMLElement>(".yui-status__passthrough-label")!;
  const rootRect = root.getBoundingClientRect();

  const compact = root.classList.contains("is-compact-siblings");
  expect(rootRect.left).toBeGreaterThanOrEqual(0);
  expect(rootRect.right).toBeLessThanOrEqual(400);
  expect(rootRect.width).toBeLessThanOrEqual(377);
  expect(ptLabel.scrollWidth).toBeLessThanOrEqual(ptLabel.clientWidth + 1);
  expect(getComputedStyle(mic).display).not.toBe("none");
  expect(getComputedStyle(dot).display).not.toBe("none");
  if (compact) {
    expect(getComputedStyle(label).display).toBe("none");
  } else {
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
  }
});

it.each([
  "en",
  "ko",
  "ja",
] as const)("rests as the icon alone and reveals All commands on with Turn off inside 400px (%s)", async (locale) => {
  setLocale(locale);
  const mount = document.querySelector<HTMLElement>(".yui-root")!;
  const voice = createVoiceInputStatus();
  const statusLabel = createStatusLabel({
    mount,
    voice,
    allCommands: {
      on: () => true,
      subscribe: () => () => {},
      turnOff: async () => {},
    },
  });
  disposers.push(() => statusLabel.dispose());

  await settle();

  const root = statusLabel.el;
  expect(root.hidden).toBe(false);
  const iconBtn = root.querySelector<HTMLButtonElement>(".yui-status__allow-all-btn");
  expect(iconBtn).not.toBeNull();
  expect(iconBtn!.getAttribute("aria-expanded")).toBe("false");
  expect(root.querySelector(".yui-status__allow-all-detail")).toBeNull();
  const restRect = root.getBoundingClientRect();
  expect(restRect.left).toBeGreaterThanOrEqual(0);
  expect(restRect.right).toBeLessThanOrEqual(400);
  expect(restRect.width).toBeLessThanOrEqual(60);

  iconBtn!.click();
  await settle();

  expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
  const detail = root.querySelector<HTMLElement>(".yui-status__allow-all-detail");
  const offBtn = root.querySelector<HTMLButtonElement>(".yui-status__allow-all-off");
  expect(detail).not.toBeNull();
  expect(offBtn).not.toBeNull();

  const revealedRect = root.getBoundingClientRect();
  const offRect = offBtn!.getBoundingClientRect();
  expect(revealedRect.left).toBeGreaterThanOrEqual(0);
  expect(revealedRect.right).toBeLessThanOrEqual(400);
  expect(revealedRect.width).toBeLessThanOrEqual(377);
  expect(revealedRect.width).toBeGreaterThan(restRect.width);
  expect(detail!.scrollWidth).toBeLessThanOrEqual(detail!.clientWidth + 1);
  expect(offRect.right).toBeLessThanOrEqual(revealedRect.right);
  expect(offRect.width).toBeGreaterThan(0);
});
