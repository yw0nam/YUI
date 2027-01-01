// Icon-only status label geometry, four-icon fit, Click-through onset and wrapped failure notices measured in WebKit at 400x600.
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
  ["bare typed notice at 100%", false, "1"],
  ["with capture active at 100%", true, "1"],
  ["with capture active at 140%", true, "1.4"],
] as const)("wraps a failure detail cleanly inside a 400px window (%s)", async (_name, capture, scale) => {
  if (scale !== "1") document.documentElement.style.setProperty("--yui-text-scale", scale);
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
  const label = root.querySelector<HTMLElement>(".yui-status__detail .yui-status__label")!;
  const action = root.querySelector<HTMLElement>(".yui-status__detail .yui-status__action")!;
  const rootRect = root.getBoundingClientRect();
  const labelRect = label.getBoundingClientRect();
  const actionRect = action.getBoundingClientRect();

  expect(root.dataset.wrap).toBe("true");
  expect(rootRect.left).toBeGreaterThanOrEqual(0);
  expect(rootRect.right).toBeLessThanOrEqual(400);
  expect(rootRect.width).toBeLessThanOrEqual(377);
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
  expect(rootRect.height).toBeGreaterThan(32);
  // The action sits after the message text (below it or to its right) and inside the pill.
  const belowLabel = actionRect.top >= labelRect.bottom - 4;
  const rightOfLabel = actionRect.left >= labelRect.right - 1;
  expect(belowLabel || rightOfLabel).toBe(true);
  expect(actionRect.left).toBeGreaterThanOrEqual(rootRect.left);
  expect(actionRect.right).toBeLessThanOrEqual(rootRect.right);
  expect(rootRect.right - actionRect.right).toBeLessThanOrEqual(24);
});

it.each([
  "en",
  "ko",
  "ja",
] as const)("fits four icons at rest and auto-reveals Click-through cleanly at 140% inside 400px (%s)", async (locale) => {
  setLocale(locale);
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  const mount = document.querySelector<HTMLElement>(".yui-root")!;
  const screenSettings = createFlagSettings(true);
  const voice = createVoiceInputStatus();
  const clickThrough = createFlagSettings(false);
  const statusLabel = createStatusLabel({
    mount,
    screenSettings,
    voice,
    clickThrough,
    allCommands: {
      on: () => true,
      subscribe: () => () => {},
      turnOff: async () => {},
    },
    rest: {
      rest: () => ({
        kind: "rest",
        choice: "morning",
        startedAt: Date.now(),
        endsAt: new Date(2026, 10, 27, 8, 0).getTime(),
      }),
      focusBreak: () => null,
      subscribeRest: () => () => {},
    },
    onEndRest() {},
  });
  disposers.push(
    () => statusLabel.dispose(),
    () => screenSettings.dispose(),
    () => clickThrough.dispose(),
  );

  voice.set("listening");
  await settle();

  const root = statusLabel.el;
  const restRect = root.getBoundingClientRect();
  expect(root.querySelectorAll("[data-status-btn]").length).toBe(4);
  expect(root.querySelector(".yui-status__detail")).toBeNull();
  expect(restRect.left).toBeGreaterThanOrEqual(0);
  expect(restRect.right).toBeLessThanOrEqual(400);
  expect(restRect.width).toBeLessThanOrEqual(200);

  // Turning Click-through on auto-reveals its tray hint cleanly within the 400px window.
  clickThrough.setEnabled(true);
  await settle();

  const revealedRect = root.getBoundingClientRect();
  const ptBtn = root.querySelector<HTMLButtonElement>('[data-status-btn="passthrough"]')!;
  const detailLabel = root.querySelector<HTMLElement>(".yui-status__detail .yui-status__label")!;
  expect(ptBtn.getAttribute("aria-expanded")).toBe("true");
  expect(revealedRect.left).toBeGreaterThanOrEqual(0);
  expect(revealedRect.right).toBeLessThanOrEqual(400);
  expect(revealedRect.width).toBeLessThanOrEqual(377);
  expect(detailLabel.scrollWidth).toBeLessThanOrEqual(detailLabel.clientWidth + 1);
});

it.each([
  "en",
  "ko",
  "ja",
] as const)("rests as the padlock icon alone and reveals All commands on with Turn off inside 400px (%s)", async (locale) => {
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
  expect(root.querySelector(".yui-status__detail")).toBeNull();
  const restRect = root.getBoundingClientRect();
  expect(restRect.left).toBeGreaterThanOrEqual(0);
  expect(restRect.right).toBeLessThanOrEqual(400);
  expect(restRect.width).toBeLessThanOrEqual(60);

  iconBtn!.click();
  await settle();

  expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
  const detail = root.querySelector<HTMLElement>(".yui-status__detail");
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

it.each([
  "en",
  "ko",
  "ja",
] as const)("reveals the screen-watch and capture details with their page actions inside 400px at 140%, beside a third icon (%s)", async (locale) => {
  setLocale(locale);
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  const mount = document.querySelector<HTMLElement>(".yui-root")!;
  const settings = createScreenshotSettings();
  settings.setEnabled(true);
  const screenSettings = createFlagSettings(true);
  const voice = createVoiceInputStatus();
  const statusLabel = createStatusLabel({
    mount,
    settings,
    screenSettings,
    voice,
    onOpenSettings() {},
  });
  disposers.push(
    () => statusLabel.dispose(),
    () => screenSettings.dispose(),
  );

  voice.set("listening");
  await settle();

  const root = statusLabel.el;
  for (const key of ["screen", "capture"] as const) {
    root.querySelector<HTMLButtonElement>(`[data-status-btn="${key}"]`)!.click();
    await settle();

    const detail = root.querySelector<HTMLElement>(".yui-status__detail");
    const action = root.querySelector<HTMLElement>(".yui-status__detail .yui-status__action");
    expect(detail).not.toBeNull();
    expect(action).not.toBeNull();
    const rect = root.getBoundingClientRect();
    const actionRect = action!.getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(400);
    expect(rect.width).toBeLessThanOrEqual(377);
    expect(detail!.scrollWidth).toBeLessThanOrEqual(detail!.clientWidth + 1);
    expect(actionRect.right).toBeLessThanOrEqual(rect.right);
    expect(actionRect.width).toBeGreaterThan(0);
  }

  // Front-window capture shows both Turn off and Open Connection inside 400px at >= 24px height.
  settings.setSource({ kind: "front_window" });
  root.querySelector<HTMLButtonElement>('[data-status-btn="capture"]')!.click();
  await settle();

  const detail = root.querySelector<HTMLElement>(".yui-status__detail")!;
  const actions = [
    ...root.querySelectorAll<HTMLElement>(".yui-status__detail .yui-status__action"),
  ];
  expect(actions).toHaveLength(2);
  const rect = root.getBoundingClientRect();
  expect(rect.left).toBeGreaterThanOrEqual(0);
  expect(rect.right).toBeLessThanOrEqual(400);
  expect(rect.width).toBeLessThanOrEqual(377);
  expect(detail.scrollWidth).toBeLessThanOrEqual(detail.clientWidth + 1);
  for (const action of actions) {
    const actionRect = action.getBoundingClientRect();
    expect(actionRect.left).toBeGreaterThanOrEqual(0);
    expect(actionRect.right).toBeLessThanOrEqual(400);
    expect(actionRect.right).toBeLessThanOrEqual(rect.right);
    expect(actionRect.height).toBeGreaterThanOrEqual(24);
  }
});

it.each([
  "en",
  "ko",
  "ja",
] as const)("reveals a break with End now whole inside 400px at 140% (%s)", async (locale) => {
  setLocale(locale);
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  const statusLabel = createStatusLabel({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    voice: createVoiceInputStatus(),
    rest: {
      rest: () => null,
      focusBreak: () => ({ endsAt: Date.now() + 600_000 }),
      subscribeRest: () => () => {},
    },
    onEndRest() {},
  });
  disposers.push(() => statusLabel.dispose());

  statusLabel.el.querySelector<HTMLButtonElement>('[data-status-btn="rest"]')?.click();
  await settle();

  const label = statusLabel.el.querySelector<HTMLElement>(".yui-status__label");
  const rect = statusLabel.el.getBoundingClientRect();
  expect(label?.scrollWidth ?? Number.NaN).toBeLessThanOrEqual((label?.clientWidth ?? 0) + 1);
  expect(rect.width).toBeLessThanOrEqual(377);
  expect(statusLabel.el.querySelector(".yui-status__action")).not.toBeNull();
});

it.each([
  "en",
  "ko",
  "ja",
] as const)("keeps the running tool visible beside Voice off and an expanded Focus inside 400px at 140% (%s)", async (locale) => {
  setLocale(locale);
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  const statusLabel = createStatusLabel({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    voice: createVoiceInputStatus(),
    rest: {
      rest: () => ({
        kind: "focus",
        choice: "focus_25",
        startedAt: Date.now(),
        endsAt: Date.now() + 25 * 60_000,
      }),
      focusBreak: () => null,
      subscribeRest: () => () => {},
    },
    onEndRest() {},
    voiceOutput: {
      get: () => ({ enabled: false }),
      setEnabled: () => {},
      subscribe: () => () => {},
    },
  });
  disposers.push(() => statusLabel.dispose());

  statusLabel.showTool("web_search");
  await settle();
  statusLabel.el.querySelector<HTMLButtonElement>('[data-status-btn="rest"]')!.click();
  await settle();

  const root = statusLabel.el;
  expect(root.querySelector('[data-status-btn="tool"]')).not.toBeNull();
  expect(root.querySelector('[data-status-btn="voiceOff"]')).not.toBeNull();
  const restBtn = root.querySelector<HTMLButtonElement>('[data-status-btn="rest"]')!;
  expect(restBtn.getAttribute("aria-expanded")).toBe("true");

  const rect = root.getBoundingClientRect();
  const detail = root.querySelector<HTMLElement>(".yui-status__detail")!;
  const label = root.querySelector<HTMLElement>(".yui-status__detail .yui-status__label")!;
  const action = root.querySelector<HTMLElement>(".yui-status__detail .yui-status__action")!;
  expect(rect.left).toBeGreaterThanOrEqual(0);
  expect(rect.right).toBeLessThanOrEqual(400);
  expect(rect.width).toBeLessThanOrEqual(377);
  for (const el of root.querySelectorAll<HTMLElement>("[data-status-btn]")) {
    const btnRect = el.getBoundingClientRect();
    expect(btnRect.left).toBeGreaterThanOrEqual(rect.left);
    expect(btnRect.right).toBeLessThanOrEqual(rect.right);
  }
  expect(detail.scrollWidth).toBeLessThanOrEqual(detail.clientWidth + 1);
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
  expect(action.getBoundingClientRect().right).toBeLessThanOrEqual(rect.right);
  expect(action.scrollWidth).toBeLessThanOrEqual(action.clientWidth + 1);
});

it.each([
  ["en", "Today's free requests are used up", "Use another key"],
  ["ko", "창 제목을 볼 수 없어요", "화면 기록 설정 열기"],
  ["ja", "ウィンドウのタイトルが見えません", "画面収録の設定を開く"],
] as const)("opens the notebook's trouble and its fix whole inside 400px at 140%, beside a second icon (%s)", async (locale, text, fix) => {
  setLocale(locale);
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  const voice = createVoiceInputStatus();
  const statusLabel = createStatusLabel({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    voice,
  });
  disposers.push(() => statusLabel.dispose());
  voice.set("listening");
  statusLabel.setNoticing({
    get: () => ({
      look: "trouble",
      text,
      danger: true,
      action: { label: fix, onClick() {} },
      menuOpen: false,
      coversScreen: false,
    }),
    subscribe: () => () => {},
    onPress() {},
  });
  await settle();

  const root = statusLabel.el;
  const cut = [
    ...root.querySelectorAll<HTMLElement>(".yui-status__label, .yui-status__action"),
  ].map((el) => [el.textContent, el.scrollWidth > el.clientWidth + 1]);
  const rect = root.getBoundingClientRect();
  expect([cut, rect.left >= 0, rect.right <= 400]).toEqual([
    [
      [text, false],
      [fix, false],
    ],
    true,
    true,
  ]);
});

it.each([
  "en",
  "ko",
  "ja",
] as const)("fits the note-pic notebook and quiet picture capture icon inside 400px at 140% (%s)", async (locale) => {
  setLocale(locale);
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  const voice = createVoiceInputStatus();
  const statusLabel = createStatusLabel({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    voice,
  });
  disposers.push(() => statusLabel.dispose());
  statusLabel.setNoticing({
    get: () => ({
      look: "pic",
      text: "Remembering",
      danger: false,
      menuOpen: false,
      coversScreen: true,
      lastPicture: { app: "VS Code", at: Date.now() },
    }),
    subscribe: () => () => {},
    onPress() {},
  });
  await settle();

  const root = statusLabel.el;
  const capBtn = root.querySelector<HTMLButtonElement>('[data-status-btn="capture"]')!;
  expect(root.querySelector('[data-status-btn="noticing"] [data-icon="note-pic"]')).not.toBeNull();
  expect(capBtn.getAttribute("aria-expanded")).toBe("false");
  capBtn.click();
  await settle();

  const label = root.querySelector<HTMLElement>(".yui-status__detail .yui-status__label")!;
  const rect = root.getBoundingClientRect();
  expect([
    label.scrollWidth <= label.clientWidth + 1,
    rect.left >= 0,
    rect.right <= 400,
    rect.width <= 377,
  ]).toEqual([true, true, true, true]);
});

it("anchors the settled status label at top 10px, centered inside a 600x600 window", async () => {
  await page.viewport(600, 600);
  const mount = document.querySelector<HTMLElement>(".yui-root")!;
  const voice = createVoiceInputStatus();
  const statusLabel = createStatusLabel({ mount, voice });
  disposers.push(() => statusLabel.dispose());

  voice.set("listening");
  await settle();
  for (const animation of document.getAnimations()) {
    if (animation.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY) {
      animation.finish();
    }
  }
  await new Promise(requestAnimationFrame);

  const rect = statusLabel.el.getBoundingClientRect();
  expect(Math.round(rect.top)).toBe(10);
  expect(Math.round(rect.height)).toBe(28);
  expect(Math.abs((rect.left + rect.right) / 2 - 300)).toBeLessThanOrEqual(1);
  expect(rect.left).toBeGreaterThanOrEqual(0);
  expect(rect.right).toBeLessThanOrEqual(600);
});
