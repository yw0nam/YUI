// @vitest-environment jsdom
/**
 * The status label: screen watch, capture, voice, tool, Rest, Click-through, all-commands and
 * failure tells as icon buttons at the top of the character window with in-place detail reveal.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./status-label.css", () => ({}));

import { createScreenshotSettings } from "../../settings/capture/screenshot-settings";
import { createFlagSettings } from "../../settings/persisted-store";
import type { RestState } from "../../settings/rest/rest-choices";
import { createRestSettings } from "../../settings/rest/rest-settings";
import { createVoiceOutput, type VoiceOutput } from "../../settings/voice/output/voice-output";
import { setLocale, t } from "../i18n";
import { screenBlockedNotice } from "../notices/screen-blocked";
import { INTERACTIVE_OVERLAY_SELECTORS } from "../surfaces/interactive-overlay";
import type { NoticingTell } from "./noticing-tell";
import { applyToolStatus, createStatusLabel, type StatusLabel } from "./status-label";
import type { TurnNotice } from "./turn-notice";
import { createVoiceInputStatus } from "./voice-input-status";

const pending = new Map<number, FrameRequestCallback>();
let nextFrame = 1;

// Every label mounts a React root; each one is unmounted in afterEach.
const created: StatusLabel[] = [];

function flushFrames(): void {
  for (const cb of [...pending.values()]) cb(0);
  pending.clear();
}

function opacityTransitionEnd(el: HTMLElement): void {
  el.dispatchEvent(new TransitionEvent("transitionend", { propertyName: "opacity" }));
}

function fakeNotice() {
  let current: TurnNotice | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    subscribe: (cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    set(next: TurnNotice | null) {
      current = next;
      for (const cb of listeners) cb();
    },
    clear() {
      this.set(null);
    },
  };
}

type FakeBreak = { endsAt: number };

function fakeRest(initial: RestState | null, initialBreak: FakeBreak | null = null) {
  let current = initial;
  let focusBreak = initialBreak;
  const listeners = new Set<() => void>();
  return {
    rest: () => current,
    focusBreak: () => focusBreak,
    subscribeRest: (cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    set(next: RestState | null, nextBreak: FakeBreak | null = null) {
      current = next;
      focusBreak = nextBreak;
      for (const cb of listeners) cb();
    },
  };
}

function fakeAllCommands(initial: boolean, turnOffImpl?: () => Promise<void>) {
  let current = initial;
  const listeners = new Set<() => void>();
  const turnOff = vi.fn(turnOffImpl ?? (async () => {}));
  return {
    on: () => current,
    subscribe: (cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    turnOff,
    set(next: boolean) {
      current = next;
      for (const cb of listeners) cb();
    },
  };
}

function setup(
  opts: {
    capture?: boolean;
    screen?: boolean;
    withCaptureSetting?: boolean;
    withToggle?: boolean;
    withMicSettings?: boolean;
    onEndRest?: () => void;
    rest?: ReturnType<typeof fakeRest>;
    clickThrough?: ReturnType<typeof createFlagSettings>;
    allCommands?: ReturnType<typeof fakeAllCommands>;
    voiceOutput?: VoiceOutput;
  } = {},
) {
  const rest = opts.rest;
  const clickThrough = opts.clickThrough;
  const allCommands = opts.allCommands;
  const notice = fakeNotice();
  const info = fakeNotice();
  // The pet window mounts the label in its root.
  const mount = document.createElement("div");
  mount.className = "yui-root";
  document.body.appendChild(mount);
  const settings = createScreenshotSettings();
  settings.setEnabled(opts.capture ?? false);
  const screenSettings = createFlagSettings(opts.screen ?? false);
  const voice = createVoiceInputStatus();
  const onOpenSettings = vi.fn();
  const onToggleVoice = vi.fn();
  const onOpenMicSettings = vi.fn();
  const onEndRest = opts.onEndRest ?? vi.fn();
  const statusLabel = createStatusLabel({
    ...(opts.withCaptureSetting === false ? {} : { settings }),
    screenSettings,
    mount,
    voice,
    onOpenSettings,
    notice,
    info,
    ...(opts.withToggle ? { onToggleVoice } : {}),
    ...(opts.withMicSettings ? { onOpenMicSettings } : {}),
    ...(opts.onEndRest ? { onEndRest } : {}),
    ...(rest ? { rest } : {}),
    ...(clickThrough ? { clickThrough } : {}),
    ...(allCommands ? { allCommands } : {}),
    ...(opts.voiceOutput ? { voiceOutput: opts.voiceOutput } : {}),
  });
  created.push(statusLabel);
  flushFrames();
  const q = <T extends Element>(sel: string): T => mount.querySelector<T>(sel)!;
  return {
    mount,
    settings,
    screenSettings,
    voice,
    statusLabel,
    onOpenSettings,
    onToggleVoice,
    onOpenMicSettings,
    onEndRest,
    notice,
    info,
    root: () => q<HTMLElement>(".yui-status"),
    seg: (key: string) => mount.querySelector<HTMLElement>(`[data-status-seg="${key}"]`),
    btn: (key: string) => mount.querySelector<HTMLButtonElement>(`[data-status-btn="${key}"]`),
    screen: () => mount.querySelector<HTMLButtonElement>(".yui-status__screen"),
    capture: () => mount.querySelector<HTMLButtonElement>(".yui-status__capture"),
    mic: () => mount.querySelector<HTMLButtonElement>(".yui-status__voice"),
    tool: () => mount.querySelector<HTMLButtonElement>(".yui-status__tool"),
    dot: (key: "voice" | "tool" = "voice") =>
      mount.querySelector<HTMLElement>(`[data-status-btn="${key}"] .yui-status__dot`),
    detail: () => mount.querySelector<HTMLElement>(".yui-status__detail"),
    label: () => mount.querySelector<HTMLElement>(".yui-status__detail .yui-status__label"),
    action: () => mount.querySelector<HTMLButtonElement>(".yui-status__detail .yui-status__action"),
    actions: () => [
      ...mount.querySelectorAll<HTMLButtonElement>(".yui-status__detail .yui-status__action"),
    ],
    hover: (key: string) => {
      mount
        .querySelector<HTMLElement>(`[data-status-seg="${key}"]`)
        ?.dispatchEvent(new Event("pointerenter"));
    },
    leave: (key: string) => {
      mount
        .querySelector<HTMLElement>(`[data-status-seg="${key}"]`)
        ?.dispatchEvent(new Event("pointerleave"));
    },
    matchAny: (): Element | null => {
      for (const selector of INTERACTIVE_OVERLAY_SELECTORS) {
        const el = mount.querySelector(selector);
        if (el) return el;
      }
      return null;
    },
  };
}

type StatusLabelHarness = ReturnType<typeof setup>;

beforeEach(() => {
  pending.clear();
  nextFrame = 1;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    pending.set(nextFrame, cb);
    return nextFrame++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => pending.delete(id));
  setLocale("en");
});

afterEach(() => {
  for (const statusLabel of created.splice(0)) statusLabel.dispose();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setLocale("en");
});

describe("status label — nothing to report", () => {
  it("stays hidden with capture off, voice idle and no tool", () => {
    const p = setup();
    expect(p.root().hidden).toBe(true);
    expect(p.root().getAttribute("role")).toBe("status");
    expect(p.root().getAttribute("aria-live")).toBe("polite");
  });
});

describe("status label — Rest", () => {
  const at = (h: number, m: number) => new Date(2026, 10, 27, h, m).getTime();
  const now = Date.now();

  it.each([
    [
      "a Rest until morning",
      { kind: "rest", choice: "morning", startedAt: now, endsAt: at(8, 0) },
      "Resting · until 08:00",
    ],
    [
      "a Rest until the user turns it off",
      { kind: "rest", choice: "until_off", startedAt: now },
      "Resting",
    ],
    [
      "Focus 25 at its start",
      { kind: "focus", choice: "focus_25", startedAt: now, endsAt: now + 1_500_000 },
      "Focus · 25 min left",
    ],
    [
      "Focus 25 a minute in",
      { kind: "focus", choice: "focus_25", startedAt: now - 60_000, endsAt: now + 1_440_000 },
      "Focus · 24 min left",
    ],
    ["a quiet span", { kind: "quiet", endsAt: at(12, 0) }, "Quiet · until 12:00"],
    ["an all-day quiet span", { kind: "quiet" }, "Quiet"],
  ] as const)("reads %s as an icon at rest, reveals its text on click, and hides once it ends", (_name, state, text) => {
    const rest = fakeRest(state);
    const p = setup({ rest });

    expect(p.root().hidden).toBe(false);
    const restBtn = p.btn("rest");
    expect(restBtn).not.toBeNull();
    expect(restBtn!.getAttribute("aria-label")).toBe(text);
    expect(restBtn!.getAttribute("title")).toBe(text);
    expect(p.detail()).toBeNull();

    restBtn!.click();
    expect(p.label()?.textContent).toBe(text);

    rest.set(null);
    opacityTransitionEnd(p.root());
    expect(p.root().hidden).toBe(true);
  });

  it("reads a break over a quiet span, with End now, and draws it with its own icon", () => {
    const onEndRest = vi.fn();
    const rest = fakeRest({ kind: "quiet" });
    const p = setup({ rest, onEndRest });
    const moon = p.btn("rest")!.innerHTML;

    rest.set({ kind: "quiet" }, { endsAt: Date.now() + 180_000 });
    p.btn("rest")!.click();
    const read = [p.label()?.textContent, p.action()?.textContent];
    p.action()?.click();

    expect(read).toEqual(["Break · 3 min left", "End now"]);
    expect(p.btn("rest")!.innerHTML).not.toBe(moon);
    expect(onEndRest).toHaveBeenCalledOnce();
  });

  it("reveals a Focus start and a break start once each, folding after --yui-dwell", () => {
    vi.useFakeTimers();
    const start = Date.now();
    const focus: RestState = {
      kind: "focus",
      choice: "focus_25",
      startedAt: start,
      endsAt: start + 1_500_000,
    };
    const rest = fakeRest(null);
    const p = setup({ rest });
    const shown = () => p.label()?.textContent ?? null;
    const reads: (string | null)[] = [];

    rest.set(focus);
    reads.push(shown());
    vi.advanceTimersByTime(5000);
    reads.push(shown());
    vi.advanceTimersByTime(55_000);
    rest.set(focus);
    reads.push(shown());
    vi.setSystemTime(start + 1_500_000);
    rest.set(null, { endsAt: start + 1_800_000 });
    reads.push(shown());
    vi.advanceTimersByTime(5000);
    reads.push(shown());

    expect(reads).toEqual(["Focus · 25 min left", null, null, "Break · 5 min left", null]);
  });

  it("ends the Focus alone on a double-click of End now, though the break draws the same button", () => {
    const rest = fakeRest({
      kind: "focus",
      choice: "focus_25",
      startedAt: now,
      endsAt: now + 60_000,
    });
    const onEndRest = vi.fn(() => rest.set(null, { endsAt: now + 300_000 }));
    const p = setup({ rest, onEndRest });
    p.btn("rest")!.click();

    for (const detail of [1, 2])
      p.action()!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail }));

    expect(onEndRest).toHaveBeenCalledOnce();
  });

  it("leaves the slot to a failure still in its dwell when a break starts", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const rest = fakeRest({
      kind: "focus",
      choice: "focus_25",
      startedAt: now,
      endsAt: now + 60_000,
    });
    const p = setup({ rest });
    p.notice.set({ message: "Auth failed · check API key" });
    vi.advanceTimersByTime(4000);

    rest.set(null, { endsAt: now + 300_000 });
    const during = p.label()?.textContent;
    vi.advanceTimersByTime(1000);

    expect([during, p.detail()]).toEqual(["Auth failed · check API key", null]);
  });

  it.each([
    [
      "a Focus",
      { kind: "focus", choice: "focus_25", startedAt: now - 60_000, endsAt: now + 1_440_000 },
      null,
    ],
    ["a break", null, { endsAt: now + 180_000 }],
  ] as const)("rests as an icon when the window opens in the middle of %s", (_name, state, focusBreak) => {
    const p = setup({ rest: fakeRest(state, focusBreak) });

    expect(p.btn("rest")?.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("status label — her voice off in a Focus", () => {
  const focus = (): RestState => ({
    kind: "focus",
    choice: "focus_25",
    startedAt: Date.now(),
    endsAt: Date.now() + 1_500_000,
  });
  const icons = (p: StatusLabelHarness) =>
    [...p.root().querySelectorAll<HTMLElement>("[data-status-seg]")].map(
      (seg) => seg.dataset.statusSeg,
    );

  it("shows the muted speaker before the moon only while a Focus runs with her voice off", () => {
    const rest = fakeRest({ kind: "rest", choice: "until_off", startedAt: Date.now() });
    const voiceOutput = createVoiceOutput({
      ttsSettings: createFlagSettings(false),
      restSettings: createRestSettings(),
    });
    const p = setup({ rest, voiceOutput });
    const seen = [icons(p)];

    rest.set(focus());
    seen.push(icons(p));
    // The Focus opens its own detail; the muted speaker stays an icon beside it.
    expect(p.label()?.textContent).toBe("Focus · 25 min left");

    voiceOutput.setEnabled(true);
    seen.push(icons(p));
    voiceOutput.setEnabled(false);
    seen.push(icons(p));
    rest.set({ kind: "quiet" });
    seen.push(icons(p));

    expect(seen).toEqual([
      ["rest"],
      ["voiceOff", "rest"],
      ["rest"],
      ["voiceOff", "rest"],
      ["rest"],
    ]);
  });

  it("turns her voice on from the muted speaker's detail, which leaves with it", () => {
    const restSettings = createRestSettings();
    restSettings.start("focus_25");
    restSettings.setVoiceOff(true);
    const voiceOutput = createVoiceOutput({
      ttsSettings: createFlagSettings(true),
      restSettings,
    });
    const p = setup({ rest: fakeRest(focus()), voiceOutput });

    p.btn("voiceOff")?.click();
    expect([p.label()?.textContent, p.action()?.textContent]).toEqual(["Voice off", "Turn on"]);

    p.action()!.click();
    expect(voiceOutput.get().enabled).toBe(true);
    expect(icons(p)).toEqual(["rest"]);
  });
});

describe("status label — capture only", () => {
  it("shows the capture button alone, named by the watching label", () => {
    const p = setup({ capture: true });

    expect(p.root().hidden).toBe(false);
    expect(p.root().classList.contains("is-visible")).toBe(true);
    expect(p.capture()).not.toBeNull();
    expect(p.capture()!.getAttribute("aria-label")).toBe(t("capture.watching"));
    expect(p.capture()!.getAttribute("title")).toBe(t("capture.watching"));
    expect(p.capture()!.querySelector(".yui-status__capture-dot")).not.toBeNull();
    expect(p.mic()).toBeNull();
    expect(p.detail()).toBeNull();
  });

  it("reveals the capture detail on click, with an action that opens Connection", () => {
    const p = setup({ capture: true });

    p.capture()!.click();
    expect(p.onOpenSettings).not.toHaveBeenCalled();
    expect(p.capture()!.getAttribute("aria-expanded")).toBe("true");
    expect(p.label()?.textContent).toBe("Watching your screen");
    expect(p.action()?.textContent).toBe("Open Connection");

    p.action()!.click();
    expect(p.onOpenSettings.mock.calls).toEqual([["connection", "permissions"]]);
  });

  it("takes OS clicks on the capture button only while capture is on, from the start of the fade", () => {
    const p = setup({ capture: true });
    expect(p.matchAny()).toBe(p.capture());

    p.settings.setEnabled(false);
    expect(p.root().hidden).toBe(false);
    expect(p.matchAny()).toBeNull();
  });

  it("leaves the a11y tree only once the fade-out settles", () => {
    const p = setup({ capture: true });

    p.settings.setEnabled(false);
    expect(p.root().classList.contains("is-visible")).toBe(false);
    expect(p.root().hidden).toBe(false);

    opacityTransitionEnd(p.root());
    expect(p.root().hidden).toBe(true);

    p.settings.setEnabled(true);
    expect(p.root().hidden).toBe(false);
  });

  it.each([
    [
      "front_window",
      { kind: "front_window" as const },
      "Watching this window",
      ["Turn off", "Open Connection"],
    ],
    [
      "display",
      { kind: "monitor" as const, index: 0 },
      "Watching your screen",
      ["Open Connection"],
    ],
  ])("shows the detail and actions for a %s source", (_name, source, detail, expectedActions) => {
    const p = setup({ capture: true });
    p.settings.setSource(source);

    p.capture()!.click();
    expect(p.capture()!.getAttribute("aria-label")).toBe(detail);
    expect(p.label()?.textContent).toBe(detail);
    expect(p.actions().map((b) => b.textContent)).toEqual(expectedActions);
  });

  it("Turn off disables sending, removes the dot, and focuses Undo; Undo restores it and focuses the icon button", () => {
    const p = setup({ capture: true });
    p.settings.setAllowRequests(true);
    p.settings.setSource({ kind: "front_window" });

    p.capture()!.click();
    p.actions()[0]!.click();

    expect(p.settings.get().enabled).toBe(false);
    expect(p.settings.get().allowRequests).toBe(true);
    expect(p.capture()!.querySelector(".yui-status__capture-dot")).toBeNull();
    expect(p.label()?.textContent).toBe("Screen with each message turned off");
    expect(p.actions().map((b) => b.textContent)).toEqual(["Undo"]);
    expect(document.activeElement).toBe(p.actions()[0]);

    p.actions()[0]!.click();

    expect(p.settings.get().enabled).toBe(true);
    expect(p.capture()!.querySelector(".yui-status__capture-dot")).not.toBeNull();
    expect(document.activeElement).toBe(p.capture());
  });

  it("holds the Turn off undo segment for 5 s across window blur, extends while focused, and ends when focus leaves", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    // 1. After 5 s without focus/pointer, the segment is gone (window blur inside 5 s does not end it).
    const first = setup({ capture: true });
    first.settings.setSource({ kind: "front_window" });
    first.capture()!.click();
    first.actions()[0]!.click();
    vi.advanceTimersByTime(2000);
    window.dispatchEvent(new Event("blur"));
    expect(first.root().hidden).toBe(false);
    expect(first.label()?.textContent).toBe("Screen with each message turned off");
    expect(first.actions().map((b) => b.textContent)).toEqual(["Undo"]);

    vi.advanceTimersByTime(2999);
    expect(first.root().classList.contains("is-visible")).toBe(true);
    vi.advanceTimersByTime(1);
    expect(first.root().classList.contains("is-visible")).toBe(false);
    opacityTransitionEnd(first.root());
    expect(first.root().hidden).toBe(true);

    // 2. With focus inside past 5 s, it stays and ends once focus leaves.
    const second = setup({ capture: true });
    second.settings.setSource({ kind: "front_window" });
    second.capture()!.click();
    second.actions()[0]!.click();
    const undoBtn = second.actions()[0]!;
    expect(document.activeElement).toBe(undoBtn);

    vi.advanceTimersByTime(6000);
    expect(second.root().classList.contains("is-visible")).toBe(true);
    expect(second.actions().map((b) => b.textContent)).toEqual(["Undo"]);

    undoBtn.blur();
    expect(second.root().classList.contains("is-visible")).toBe(false);
    opacityTransitionEnd(second.root());
    expect(second.root().hidden).toBe(true);

    // 3. Pressed with the pointer, pointer out, 5 s: gone with no blur.
    const pointer = setup({ capture: true });
    pointer.settings.setSource({ kind: "front_window" });
    pointer.hover("capture");
    pointer.actions()[0]!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(document.activeElement).not.toBe(pointer.actions()[0]);
    pointer.leave("capture");
    vi.advanceTimersByTime(4999);
    expect(pointer.root().classList.contains("is-visible")).toBe(true);
    vi.advanceTimersByTime(1);
    expect(pointer.root().classList.contains("is-visible")).toBe(false);
    opacityTransitionEnd(pointer.root());
    expect(pointer.root().hidden).toBe(true);

    // 4. Hiding the document after 5 s while held ends the elapsed Undo.
    const hidden = setup({ capture: true });
    hidden.settings.setSource({ kind: "front_window" });
    hidden.capture()!.click();
    hidden.actions()[0]!.click();
    vi.advanceTimersByTime(6000);
    expect(hidden.root().classList.contains("is-visible")).toBe(true);
    const origVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    try {
      document.dispatchEvent(new Event("visibilitychange"));
      expect(hidden.root().classList.contains("is-visible")).toBe(false);
      opacityTransitionEnd(hidden.root());
      expect(hidden.root().hidden).toBe(true);
    } finally {
      if (origVisibility) Object.defineProperty(document, "visibilityState", origVisibility);
      else Reflect.deleteProperty(document, "visibilityState");
    }
  });

  it("ends Undo at once and shows watching with its dot when sending turns back on elsewhere", () => {
    const p = setup({ capture: true });
    p.settings.setSource({ kind: "front_window" });
    p.capture()!.click();
    p.actions()[0]!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(p.capture()!.querySelector(".yui-status__capture-dot")).toBeNull();

    p.settings.setEnabled(true);

    expect(p.capture()!.querySelector(".yui-status__capture-dot")).not.toBeNull();
    expect(p.capture()!.getAttribute("aria-label")).toBe("Watching this window");
    p.capture()!.click();
    expect(p.label()?.textContent).toBe("Watching this window");
    expect(p.actions().map((b) => b.textContent)).toEqual(["Turn off", "Open Connection"]);
  });
});

describe("status label — screen watch", () => {
  it("shows the screen-watch eye button when enabled while keeping capture absent", () => {
    const p = setup();
    p.screenSettings.setEnabled(true);
    flushFrames();

    expect(p.root().hidden).toBe(false);
    expect(p.root().classList.contains("is-visible")).toBe(true);
    const screenBtn = p.screen();
    expect(screenBtn).not.toBeNull();
    expect(screenBtn!.getAttribute("aria-label")).toBe("Watching screen changes");
    expect(screenBtn!.getAttribute("title")).toBe("Watching screen changes");
    expect(p.capture()).toBeNull();
    expect(p.detail()).toBeNull();
  });

  it("reveals the screen-watch detail on click, with an action that opens Talk first", () => {
    const p = setup({ screen: true });

    p.screen()!.click();
    expect(p.onOpenSettings).not.toHaveBeenCalled();
    expect(p.screen()!.getAttribute("aria-expanded")).toBe("true");
    expect(p.label()?.textContent).toBe("Watching screen changes");
    expect(p.action()?.textContent).toBe("Open Talk first");

    p.action()!.click();
    expect(p.onOpenSettings.mock.calls).toEqual([["talk"]]);
  });

  it("hides the screen button while another tell stays, and leaves the status label once off alone", () => {
    const p = setup({ screen: true, capture: true });
    expect(p.screen()).not.toBeNull();

    p.screenSettings.setEnabled(false);
    expect(p.screen()).toBeNull();
    expect(p.root().classList.contains("is-visible")).toBe(true);

    p.screenSettings.setEnabled(true);
    p.settings.setEnabled(false);
    expect(p.screen()).not.toBeNull();

    p.screenSettings.setEnabled(false);
    expect(p.root().classList.contains("is-visible")).toBe(false);
    opacityTransitionEnd(p.root());
    expect(p.root().hidden).toBe(true);
  });

  it("shows a separator only while a segment is expanded beside another icon", () => {
    const rest = fakeRest({
      kind: "focus",
      choice: "focus_25",
      startedAt: Date.now(),
      endsAt: Date.now() + 1_500_000,
    });
    const p = setup({ screen: true, rest });

    expect(p.mount.querySelectorAll(".yui-status__sep")).toHaveLength(0);

    p.hover("rest");
    expect(p.mount.querySelectorAll(".yui-status__sep")).toHaveLength(1);
  });

  it.each([
    ["en", "Watching screen changes"],
    ["ko", "화면 변화 감지 중"],
    ["ja", "画面の変化を見守り中"],
  ] as const)("updates the screen-watch aria-label for %s without a remount", (locale, expected) => {
    const p = setup({ screen: true });
    setLocale(locale);

    const screenBtn = p.screen();
    expect(screenBtn).not.toBeNull();
    expect(screenBtn!.getAttribute("aria-label")).toBe(expected);
  });

  it("takes OS clicks on the screen button only while visible and outside relation-shift staging", () => {
    const p = setup({ screen: true });
    const screenBtn = p.screen();
    expect(screenBtn).not.toBeNull();
    expect(p.matchAny()).toBe(screenBtn);

    p.mount.dataset.relationShift = "pop";
    expect(p.matchAny()).toBeNull();

    delete p.mount.dataset.relationShift;
    expect(p.matchAny()).toBe(screenBtn);

    p.screenSettings.setEnabled(false);
    expect(p.matchAny()).toBeNull();
  });
});

describe("status label — voice", () => {
  it("shows the mic and dot for each visible state and reveals the state text on hover", () => {
    const p = setup();
    for (const state of ["listening", "asr", "fired", "error"] as const) {
      p.voice.set(state);
      expect(p.root().hidden).toBe(false);
      expect(p.mic()).not.toBeNull();
      expect(p.dot("voice")?.dataset.voice).toBe(state);
      expect(p.mic()!.getAttribute("aria-label")).toBe(
        t("aria.voice_input", { label: t(`voice.state.${state}`) }),
      );
      p.hover("voice");
      expect(p.label()?.textContent).toBe(t(`voice.state.${state}`));
    }
  });

  it("draws mic-off with the error dot when the voice fails, and mic otherwise", () => {
    const p = setup();
    p.voice.set("listening");
    expect(p.mic()?.querySelector("[data-icon]")?.getAttribute("data-icon")).toBe("mic");

    p.voice.set("error", "network_drop");
    expect(p.mic()?.querySelector("[data-icon]")?.getAttribute("data-icon")).toBe("mic-off");
    expect(p.dot("voice")?.dataset.voice).toBe("error");
  });

  it("re-renders its labels when the locale changes without a remount", () => {
    const p = setup({ capture: true });
    p.voice.set("listening");
    p.hover("voice");

    setLocale("ko");

    expect(p.label()?.textContent).toBe(t("voice.state.listening"));
    expect(p.capture()!.getAttribute("aria-label")).toBe(t("capture.watching"));
  });

  it("takes OS pointer events on the mic icon so hover and toggle work, without changing state when untoggled", () => {
    const p = setup();
    for (const [state, detail] of [
      ["error", "network_drop"],
      ["listening", undefined],
      ["asr", undefined],
      ["fired", undefined],
    ] as const) {
      p.voice.set(state, detail);
      flushFrames();
      expect(p.matchAny()).toBe(p.mic());
    }

    p.mic()!.click();
    expect(p.onOpenSettings).not.toHaveBeenCalled();
    expect(p.voice.get()).toMatchObject({ state: "fired" });
    expect(p.label()?.textContent).toBe("Sent");
  });
});

describe("status label — voice error with the server's message", () => {
  it("reads the message in the revealed voice detail and marks data-message while open", () => {
    const p = setup();
    p.voice.set("error", "network_drop", "rate limit reached");
    p.hover("voice");

    expect(p.dot("voice")?.dataset.voice).toBe("error");
    expect(p.label()?.textContent).toBe("rate limit reached");
    expect(p.root().dataset.message).toBe("true");
  });

  it("marks only the message detail, not plain state labels", () => {
    const p = setup();
    p.voice.set("error", "network_drop");
    p.hover("voice");
    expect(p.root().dataset.message).toBeUndefined();

    p.voice.set("error", "network_drop", "rate limit reached");
    p.voice.set("listening");
    expect(p.root().dataset.message).toBeUndefined();
  });

  it("goes back to the state label when the next state carries no message", () => {
    const p = setup();
    p.voice.set("error", "network_drop", "rate limit reached");
    p.hover("voice");
    p.voice.set("listening");

    expect(p.label()?.textContent).toBe(t("voice.state.listening"));
  });
});

describe("status label — mic cause labels", () => {
  it.each([
    ["mic_denied", "Mic blocked"],
    ["no_mic", "No mic"],
    ["mic_unavailable", "Mic unavailable"],
  ])("shows the %s cause as %s on hover and in aria-label", (code, label) => {
    const p = setup();
    p.voice.set("error", code);
    p.hover("voice");

    expect(p.label()?.textContent).toBe(label);
    expect(p.mic()!.getAttribute("aria-label")).toBe(t("aria.voice_input", { label }));
    expect(p.dot("voice")?.dataset.voice).toBe("error");
  });

  it("localizes the cause", () => {
    const p = setup();
    p.voice.set("error", "mic_denied");

    setLocale("ko");

    expect(p.label()?.textContent).toBe(t("voice.error.mic_denied"));
    expect(p.label()?.textContent).not.toBe("Mic blocked");
  });
});

describe("status label — Open mic settings", () => {
  it("offers the action beside Mic blocked and opens the pane without touching the mic", () => {
    const p = setup({ withMicSettings: true });
    p.voice.set("error", "mic_denied");
    flushFrames();

    expect(p.label()?.textContent).toBe("Mic blocked");
    expect(p.action()?.textContent).toBe("Open mic settings");
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => p.action()!.matches(sel))).toBe(true);
    p.action()!.click();

    expect(p.onOpenMicSettings).toHaveBeenCalledTimes(1);
    expect(p.voice.get()).toMatchObject({ state: "error", detail: "mic_denied" });
  });

  it("takes no clicks on the action while a relation shift's staging plays", () => {
    const p = setup({ withMicSettings: true });
    p.voice.set("error", "mic_denied");
    flushFrames();

    p.mount.dataset.relationShift = "pop";

    expect(p.matchAny()).toBeNull();
  });

  it("takes no clicks on the capture button while a relation shift's staging plays", () => {
    const p = setup({ capture: true });
    expect(p.matchAny()).toBe(p.capture());

    p.mount.dataset.relationShift = "pop";

    expect(p.matchAny()).toBeNull();
  });

  it.each([
    "no_mic",
    "mic_unavailable",
  ])("offers no failure segment or action beside %s", (code) => {
    const p = setup({ withMicSettings: true });
    p.voice.set("error", code);

    expect(p.btn("failure")).toBeNull();
    expect(p.action()).toBeNull();
  });

  it("offers no action without the opener, which only the desktop app on macOS gets", () => {
    const p = setup();
    p.voice.set("error", "mic_denied");

    expect(p.label()?.textContent).toBe("Mic blocked");
    expect(p.action()).toBeNull();
  });
});

describe("status label — voice toggle", () => {
  it("calls onToggleVoice from the mic button while the voice is live", () => {
    const p = setup({ withToggle: true });
    p.voice.set("listening");
    p.hover("voice");

    p.label()!.click();
    expect(p.onToggleVoice).not.toHaveBeenCalled();

    p.mic()!.click();

    expect(p.onToggleVoice).toHaveBeenCalledTimes(1);
    expect(p.mic()!.tabIndex).toBe(0);
  });

  it("reveals the voice detail on a mic click without the toggle option", () => {
    const p = setup();
    p.voice.set("listening");

    p.mic()!.click();

    expect(p.onToggleVoice).not.toHaveBeenCalled();
    expect(p.label()?.textContent).toBe("Listening…");
    expect(p.mic()!.tabIndex).toBe(0);
  });
});

describe("status label — no capture setting", () => {
  it("renders no capture button at all", () => {
    const p = setup({ withCaptureSetting: false });
    p.voice.set("listening");

    expect(p.capture()).toBeNull();
    expect(p.mic()).not.toBeNull();
  });
});

describe("status label — neutral notice", () => {
  const RELEASE = { message: "Hermes Agent is on another release" };

  it("shows the message and its action in a segment that is not a failure, and the action clears the notice", () => {
    const p = setup();
    const onClick = vi.fn();
    p.info.set({ ...RELEASE, action: { label: "Open Connection", onClick } });
    flushFrames();

    expect(p.seg("info")).not.toBeNull();
    expect(p.btn("info")?.getAttribute("aria-label")).toBe("Notice");
    expect(p.label()?.textContent).toBe("Hermes Agent is on another release");
    expect(p.action()?.textContent).toBe("Open Connection");
    expect(p.root().classList.contains("has-failure")).toBe(false);
    p.action()!.click();
    expect(onClick).toHaveBeenCalledOnce();
    expect(p.info.get()).toBeNull();
  });

  it("draws the neutral notice as the connection icon, not the warning", () => {
    const p = setup();
    p.info.set({ message: "Hermes Agent is on another release" });
    flushFrames();

    expect(p.btn("info")?.querySelector("[data-icon]")?.getAttribute("data-icon")).toBe("conn");
  });

  it("draws the failure segment and not the neutral one while a failure notice shows", () => {
    const p = setup();
    p.info.set({ ...RELEASE, action: { label: "Open Connection", onClick: vi.fn() } });
    flushFrames();
    expect(p.seg("info")).not.toBeNull();

    p.notice.set({ message: "No response · check connection" });
    flushFrames();

    expect(p.seg("failure")).not.toBeNull();
    expect(p.seg("info")).toBeNull();
  });
});

describe("status label — failed-turn notice", () => {
  it("shows the condition and its action as a button that takes OS clicks", () => {
    const p = setup();
    const onClick = vi.fn();

    p.notice.set({
      message: "Auth failed · check API key",
      action: { label: "Change key", onClick },
    });
    flushFrames();

    expect(p.root().hidden).toBe(false);
    expect(p.label()?.textContent).toBe("Auth failed · check API key");
    expect(p.action()?.textContent).toBe("Change key");
    expect(p.action()?.type).toBe("button");
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => p.action()!.matches(sel))).toBe(true);
    p.action()!.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("clicking the notice's action clears the notice", () => {
    const p = setup();
    const onClick = vi.fn();
    p.notice.set({
      message: "400 Please pass a valid API key",
      action: { label: "Check connection", onClick },
    });
    flushFrames();

    p.action()!.click();

    expect(onClick).toHaveBeenCalledOnce();
    expect(p.notice.get()).toBeNull();
    expect(p.matchAny()).toBeNull();
  });

  it("shows a notice with no action in its revealed detail without an action button", () => {
    const p = setup();

    p.notice.set({ message: "No response · check connection" });
    flushFrames();

    expect(p.label()?.textContent).toBe("No response · check connection");
    expect(p.action()).toBeNull();
    expect(p.matchAny()).toBe(p.btn("failure"));
  });

  it("leaves the mic's state alone and keeps voice available when the notice goes", () => {
    const p = setup();
    p.voice.set("listening");

    p.notice.set({ message: "Auth failed · check API key" });
    expect(p.label()?.textContent).toBe("Auth failed · check API key");
    expect(p.voice.get().state).toBe("listening");
    expect(p.mic()!.dataset.voice).toBe("listening");

    p.notice.set(null);
    p.hover("voice");
    expect(p.label()?.textContent).toBe("Listening…");
  });

  it.each([
    ["action click", (p: StatusLabelHarness) => p.action()!.click()],
    ["notice.clear()", (p: StatusLabelHarness) => p.notice.clear()],
  ])("sets data-wrap on an expanded failure notice and preserves it through fade-out after %s", (_name, dismiss) => {
    const p = setup();

    p.notice.set({
      message: "Usage limit reached · try again later",
      action: { label: "Stop starting conversations", onClick: vi.fn() },
      wrap: true,
    });
    flushFrames();
    expect(p.root().dataset.wrap).toBe("true");

    dismiss(p);
    expect(p.root().classList.contains("is-visible")).toBe(false);
    expect(p.root().dataset.wrap).toBe("true");
  });

  it("clears data-wrap when another segment opens or the failure folds, and restores it when failure opens again", () => {
    const p = setup();

    p.notice.set({
      message: "Usage limit reached · try again later",
      action: { label: "Stop starting conversations", onClick: vi.fn() },
      wrap: true,
    });
    flushFrames();
    expect(p.root().dataset.wrap).toBe("true");

    p.statusLabel.showTool("web_search");
    expect(p.root().dataset.wrap).toBe("true");

    p.hover("tool");
    expect(p.root().dataset.wrap).toBeUndefined();

    p.btn("failure")!.click();
    expect(p.root().dataset.wrap).toBe("true");
  });
});

describe("status label — screen recording blocked", () => {
  it("keeps the blocked notice and its action available while a tool runs", () => {
    const p = setup();
    const openPane = vi.fn();

    p.statusLabel.showTool("look");
    p.notice.set(screenBlockedNotice(openPane));
    flushFrames();

    expect(p.tool()?.getAttribute("aria-label")).toBe("Looking…");
    expect(p.label()?.textContent).toBe("Screen recording is off for YUI");
    expect(p.action()?.textContent).toBe("Open screen settings");
    p.action()!.click();
    expect(openPane).toHaveBeenCalledOnce();
  });

  it("shows the blocked notice without an action where no pane can open", () => {
    const p = setup();

    p.notice.set(screenBlockedNotice());
    flushFrames();

    expect(p.label()?.textContent).toBe("Screen recording is off for YUI");
    expect(p.action()).toBeNull();
  });
});

describe("status label — tool running", () => {
  it("shows the tool icon with its pulsing ash dot and reveals the tool label on hover", () => {
    const p = setup();
    p.statusLabel.showTool("web_search");
    flushFrames();

    expect(p.root().hidden).toBe(false);
    expect(p.root().classList.contains("is-visible")).toBe(true);
    expect(p.dot("tool")?.dataset.tool).toBe("running");
    expect(p.tool()?.getAttribute("aria-label")).toBe("Searching…");
    expect(p.detail()).toBeNull();

    p.hover("tool");
    expect(p.label()?.textContent).toBe("Searching…");
  });

  it("shows alongside the voice mic while the mic keeps showing the voice state", () => {
    const p = setup();
    p.voice.set("error", "network_drop");
    p.statusLabel.showTool("web_search");

    expect(p.dot("tool")?.dataset.tool).toBe("running");
    expect(p.dot("voice")?.dataset.voice).toBe("error");
    expect(p.mic()!.dataset.voice).toBe("error");
    p.hover("tool");
    expect(p.label()?.textContent).toBe("Searching…");
  });
});

describe("status label — turn tool status", () => {
  it("shows a running tool, marks it failed, and clears it on any other state", () => {
    const p = setup({ capture: true });
    applyToolStatus(p.statusLabel, { state: "running", tool_id: "web_search" });
    flushFrames();
    expect(p.dot("tool")?.dataset.tool).toBe("running");
    expect(p.tool()?.getAttribute("aria-label")).toBe("Searching…");

    applyToolStatus(p.statusLabel, { state: "failed" });
    expect(p.dot("tool")?.dataset.tool).toBe("failed");

    applyToolStatus(p.statusLabel, { state: "error" });
    flushFrames();
    expect(p.tool()).toBeNull();
  });
});

describe("status label — tool done", () => {
  it("turns the dot into the check and keeps the tool label", () => {
    const p = setup();
    p.statusLabel.showTool("web_search");
    p.statusLabel.finishTool();

    expect(p.dot("tool")?.dataset.tool).toBe("done");
    p.hover("tool");
    expect(p.label()?.textContent).toBe("Searching…");
  });

  it("holds done for 1500ms, then leaves only the capture icon", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = setup({ capture: true });
    p.statusLabel.showTool("web_search");
    flushFrames();
    p.statusLabel.finishTool();

    vi.advanceTimersByTime(1499);
    expect(p.dot("tool")?.dataset.tool).toBe("done");
    vi.advanceTimersByTime(1);

    expect(p.root().hidden).toBe(false);
    expect(p.capture()).not.toBeNull();
    expect(p.tool()).toBeNull();
  });

  it("leaves the voice segment intact when the tool finishes", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = setup();
    p.voice.set("listening");
    p.statusLabel.showTool("web_search");
    p.statusLabel.finishTool();
    vi.advanceTimersByTime(1500);

    expect(p.tool()).toBeNull();
    expect(p.dot("voice")?.dataset.voice).toBe("listening");
    p.hover("voice");
    expect(p.label()?.textContent).toBe(t("voice.state.listening"));
  });

  it("hides the status label after the hold when nothing else is reported", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = setup();
    p.statusLabel.showTool("web_search");
    flushFrames();
    p.statusLabel.finishTool();

    vi.advanceTimersByTime(1500);
    expect(p.root().classList.contains("is-visible")).toBe(false);
    opacityTransitionEnd(p.root());
    expect(p.root().hidden).toBe(true);
  });

  it("hideTool clears the tool segment at once", () => {
    const p = setup({ capture: true });
    p.statusLabel.showTool("web_search");
    p.statusLabel.hideTool();

    expect(p.tool()).toBeNull();
    expect(p.capture()).not.toBeNull();
  });

  it("finishTool is a no-op with no tool showing", () => {
    const p = setup();
    p.statusLabel.finishTool();
    expect(p.tool()).toBeNull();
    expect(p.root().hidden).toBe(true);
  });

  it("finishTool(true) marks the segment failed and holds it like done", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = setup({ capture: true });
    p.statusLabel.showTool("body_action");
    flushFrames();
    p.statusLabel.finishTool(true);

    expect(p.dot("tool")?.dataset.tool).toBe("failed");
    expect(p.tool()?.getAttribute("aria-label")).toBe("Body action…");
    vi.advanceTimersByTime(1499);
    expect(p.dot("tool")?.dataset.tool).toBe("failed");
    vi.advanceTimersByTime(1);

    expect(p.root().hidden).toBe(false);
    expect(p.capture()).not.toBeNull();
    expect(p.tool()).toBeNull();
  });

  it("a re-show during the done hold keeps the status label running", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = setup();
    p.statusLabel.showTool("web_search");
    flushFrames();
    p.statusLabel.finishTool();
    vi.advanceTimersByTime(1000);

    p.statusLabel.showTool("terminal");
    vi.advanceTimersByTime(1500);
    flushFrames();

    expect(p.dot("tool")?.dataset.tool).toBe("running");
    expect(p.tool()?.getAttribute("aria-label")).toBe("Using a terminal…");
    expect(p.root().hidden).toBe(false);
    expect(p.root().classList.contains("is-visible")).toBe(true);
  });

  it("a re-show while the dismiss fade is in flight is not hidden by the stale settle", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = setup();
    p.statusLabel.showTool("web_search");
    flushFrames();
    p.statusLabel.finishTool();
    vi.advanceTimersByTime(1500);

    p.statusLabel.showTool("terminal");
    vi.advanceTimersByTime(900);
    flushFrames();

    expect(p.root().hidden).toBe(false);
    expect(p.root().classList.contains("is-visible")).toBe(true);
  });

  it("never re-shows the status label from a frame deferred past the hide", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = setup();
    p.statusLabel.showTool("web_search");
    p.statusLabel.hideTool();
    vi.advanceTimersByTime(900);
    flushFrames();

    expect(p.root().classList.contains("is-visible")).toBe(false);
    expect(p.root().hidden).toBe(true);
  });
});

describe("status label — teardown", () => {
  it("stops a pending done hold from mutating the status label after dispose", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = setup();
    const root = p.root();
    p.statusLabel.showTool("web_search");
    p.statusLabel.finishTool();
    const dot = p.dot("tool")!;
    p.statusLabel.dispose();
    p.statusLabel.showTool("terminal");
    vi.advanceTimersByTime(2600);

    expect(dot.dataset.tool).toBe("done");
    expect(root.isConnected).toBe(false);
  });
});

describe("status label — Click-through", () => {
  it("auto-reveals the tray hint on turn-on, folds to its cursor icon after dwell, and hides when turned off", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const clickThrough = createFlagSettings(false);
    const p = setup({ clickThrough });

    clickThrough.setEnabled(true);
    flushFrames();

    expect(p.root().hidden).toBe(false);
    const ptBtn = p.btn("passthrough");
    expect(ptBtn).not.toBeNull();
    expect(ptBtn!.getAttribute("aria-label")).toBe("Click-through · Off in tray");
    expect(ptBtn!.getAttribute("title")).toBe("Click-through · Off in tray");
    expect(ptBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(p.label()?.textContent).toBe("Click-through · Off in tray");

    vi.advanceTimersByTime(5000);
    expect(ptBtn!.getAttribute("aria-expanded")).toBe("false");
    expect(p.detail()).toBeNull();

    ptBtn!.click();
    expect(p.label()?.textContent).toBe("Click-through · Off in tray");

    clickThrough.setEnabled(false);
    opacityTransitionEnd(p.root());
    expect(p.root().hidden).toBe(true);
  });
});

describe("status label — Allow all commands", () => {
  it("rests as the padlock icon alone and reveals All commands on and Turn off on click, hiding on Escape when focus is inside", async () => {
    let resolveOff!: () => void;
    const allCommands = fakeAllCommands(
      true,
      () =>
        new Promise<void>((resolve) => {
          resolveOff = resolve;
        }),
    );
    const p = setup({ allCommands });

    expect(p.root().hidden).toBe(false);
    expect(p.root().classList.contains("is-allow-all-only")).toBe(true);
    const iconBtn = p.btn("allCommands");
    expect(iconBtn).not.toBeNull();
    expect(iconBtn!.getAttribute("aria-label")).toBe("All commands on");
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("false");
    expect(p.detail()).toBeNull();
    expect(p.mount.querySelector(".yui-status__allow-all-off")).toBeNull();
    expect(p.matchAny()).toBe(iconBtn);

    // Click reveals the detail beside the icon; a second click keeps it shown.
    iconBtn!.click();
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(p.label()?.textContent).toBe("All commands on");
    const offBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-off");
    expect(offBtn).not.toBeNull();
    expect(offBtn!.textContent).toBe("Turn off");
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => p.detail()!.matches(sel))).toBe(true);

    iconBtn!.click();
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(p.mount.querySelector(".yui-status__allow-all-off")).not.toBeNull();

    // Escape while focus is on Turn off hides the detail and returns focus to the icon button.
    offBtn!.focus();
    const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    document.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("false");
    expect(p.mount.querySelector(".yui-status__allow-all-off")).toBeNull();
    expect(document.activeElement).toBe(iconBtn);

    // Revealed Turn off calls turnOff once and leaves when on() turns false.
    iconBtn!.click();
    const revealedOff = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-off");
    expect(revealedOff).not.toBeNull();
    revealedOff!.click();
    revealedOff!.click();
    expect(allCommands.turnOff).toHaveBeenCalledTimes(1);

    resolveOff();
    await Promise.resolve();
    allCommands.set(false);
    opacityTransitionEnd(p.root());
    expect(p.root().hidden).toBe(true);
  });

  it("reveals the detail on pointer enter or keyboard focus and hides after --yui-dur on leave or focus out", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const allCommands = fakeAllCommands(true);
    const p = setup({ allCommands });

    const wrap = p.seg("allCommands");
    const iconBtn = p.btn("allCommands");
    expect(wrap).not.toBeNull();
    expect(iconBtn).not.toBeNull();
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("false");

    // Hover opens immediately and hides after 200 ms (--yui-dur fallback) on pointer leave.
    wrap!.dispatchEvent(new Event("pointerenter"));
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(p.label()?.textContent).toBe("All commands on");

    wrap!.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(199);
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
    vi.advanceTimersByTime(1);
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("false");
    expect(p.mount.querySelector(".yui-status__allow-all-off")).toBeNull();

    // Keyboard focus opens, stays open when moving to Turn off, and hides after 200 ms on blur out.
    iconBtn!.focus();
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
    const offBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-off");
    expect(offBtn).not.toBeNull();
    offBtn!.focus();
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");

    offBtn!.blur();
    vi.advanceTimersByTime(199);
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
    vi.advanceTimersByTime(1);
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps the detail shown when clicked after a hover reveal, and ignores Escape when focus is outside the cue", () => {
    const allCommands = fakeAllCommands(true);
    const p = setup({ allCommands });
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    outside.focus();

    const wrap = p.seg("allCommands");
    const iconBtn = p.btn("allCommands");
    expect(wrap).not.toBeNull();
    expect(iconBtn).not.toBeNull();

    wrap!.dispatchEvent(new Event("pointerenter"));
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");

    // Clicking the icon after hovering keeps the detail shown, even on a repeated click.
    iconBtn!.click();
    iconBtn!.click();
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(p.mount.querySelector(".yui-status__allow-all-off")).not.toBeNull();

    // Escape while focus is outside the cue leaves both the detail and the event alone.
    const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    document.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(false);
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
    outside.remove();
  });

  it("hides the revealed detail on window blur and document visibilitychange to hidden", () => {
    const allCommands = fakeAllCommands(true);
    const p = setup({ allCommands });

    const wrap = p.seg("allCommands");
    const iconBtn = p.btn("allCommands");
    expect(wrap).not.toBeNull();
    expect(iconBtn).not.toBeNull();

    wrap!.dispatchEvent(new Event("pointerenter"));
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
    window.dispatchEvent(new Event("blur"));
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("false");
    expect(p.mount.querySelector(".yui-status__allow-all-off")).toBeNull();

    wrap!.dispatchEvent(new Event("pointerenter"));
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
    const origVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    try {
      document.dispatchEvent(new Event("visibilitychange"));
      expect(iconBtn!.getAttribute("aria-expanded")).toBe("false");
    } finally {
      if (origVisibility) Object.defineProperty(document, "visibilityState", origVisibility);
      else Reflect.deleteProperty(document, "visibilityState");
    }
  });

  it("reads the hide delay from --yui-dur instead of a fixed constant", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const allCommands = fakeAllCommands(true);
    const p = setup({ allCommands });
    p.root().style.setProperty("--yui-dur", "350ms");

    const wrap = p.seg("allCommands");
    const iconBtn = p.btn("allCommands");
    expect(wrap).not.toBeNull();
    expect(iconBtn).not.toBeNull();

    wrap!.dispatchEvent(new Event("pointerenter"));
    wrap!.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(349);
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
    vi.advanceTimersByTime(1);
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("false");
  });

  it("clears the pending hide timer with no callback when allow-all turns off while expanded", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const allCommands = fakeAllCommands(true);
    const p = setup({ allCommands });

    const wrap = p.seg("allCommands");
    expect(wrap).not.toBeNull();
    wrap!.dispatchEvent(new Event("pointerenter"));
    wrap!.dispatchEvent(new Event("pointerleave"));
    expect(vi.getTimerCount()).toBe(1);

    allCommands.set(false);
    opacityTransitionEnd(p.root());

    expect(vi.getTimerCount()).toBe(0);
    expect(p.root().hidden).toBe(true);
    expect(p.matchAny()).toBeNull();
    expect(() => vi.advanceTimersByTime(500)).not.toThrow();
    expect(p.root().hidden).toBe(true);
  });

  it("shows the turn-off failure notice with Try again when turnOff rejects, and retries on click", async () => {
    const turnOff = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("ipc failed"))
      .mockResolvedValueOnce(undefined);
    const allCommands = fakeAllCommands(true, turnOff);
    const p = setup({ allCommands });

    const iconBtn = p.btn("allCommands");
    expect(iconBtn).not.toBeNull();
    iconBtn!.click();
    const offBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-off");
    expect(offBtn).not.toBeNull();
    offBtn!.click();
    await Promise.resolve();
    await Promise.resolve();
    flushFrames();

    expect(p.label()?.textContent).toBe("Could not turn off. All commands is still on.");
    expect(p.action()?.textContent).toBe("Try again");
    expect(p.root().dataset.wrap).toBe("true");

    p.action()!.click();
    expect(turnOff).toHaveBeenCalledTimes(2);
  });
});

describe("status label — icon-only rest and in-place disclosure", () => {
  const at = (h: number, m: number) => new Date(2026, 10, 27, h, m).getTime();

  it("rests every active segment as an icon button with an accessible name and title, and reveals one detail at a time on hover or focus", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const rest = fakeRest({
      kind: "rest",
      choice: "morning",
      startedAt: Date.now(),
      endsAt: at(8, 0),
    });
    const clickThrough = createFlagSettings(true);
    const allCommands = fakeAllCommands(true);
    const p = setup({ screen: true, capture: true, rest, clickThrough, allCommands });
    p.voice.set("listening");
    p.statusLabel.showTool("web_search");
    flushFrames();
    // Click-through auto-reveals on onset for --yui-dwell before settling to its resting icon.
    vi.advanceTimersByTime(5000);

    // At rest, no detail words appear in the pill; every active segment is an icon button.
    expect(p.root().textContent).toBe("");
    const buttons = [...p.mount.querySelectorAll<HTMLButtonElement>("[data-status-btn]")];
    expect(buttons.map((b) => b.dataset.statusBtn)).toEqual([
      "allCommands",
      "screen",
      "capture",
      "voice",
      "tool",
      "rest",
      "passthrough",
    ]);
    for (const btn of buttons) {
      const name = btn.getAttribute("aria-label") ?? "";
      expect(name.length).toBeGreaterThan(0);
      expect(btn.getAttribute("title")).toBe(name);
      expect(btn.getAttribute("aria-expanded")).toBe("false");
      expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => btn.matches(sel))).toBe(true);
    }

    // Hovering Rest reveals its detail in place; hovering Tool switches to Tool's detail alone.
    const restSeg = p.mount.querySelector<HTMLElement>('[data-status-seg="rest"]')!;
    const toolSeg = p.mount.querySelector<HTMLElement>('[data-status-seg="tool"]')!;
    const restBtn = p.mount.querySelector<HTMLButtonElement>('[data-status-btn="rest"]')!;
    const toolBtn = p.mount.querySelector<HTMLButtonElement>('[data-status-btn="tool"]')!;
    restSeg.dispatchEvent(new Event("pointerenter"));
    expect(restBtn.getAttribute("aria-expanded")).toBe("true");
    expect(p.mount.querySelectorAll(".yui-status__detail")).toHaveLength(1);
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => p.detail()!.matches(sel))).toBe(true);
    expect(p.mount.querySelector(".yui-status__detail .yui-status__label")?.textContent).toBe(
      "Resting · until 08:00",
    );

    toolSeg.dispatchEvent(new Event("pointerenter"));
    expect(restBtn.getAttribute("aria-expanded")).toBe("false");
    expect(toolBtn.getAttribute("aria-expanded")).toBe("true");
    expect(p.mount.querySelectorAll(".yui-status__detail")).toHaveLength(1);
    expect(p.mount.querySelector(".yui-status__detail .yui-status__label")?.textContent).toBe(
      "Searching…",
    );

    // Focus reveals Click-through's tray hint detail; pointer leave/blur folds after --yui-dur.
    toolSeg.dispatchEvent(new Event("pointerleave"));
    const ptBtn = p.mount.querySelector<HTMLButtonElement>('[data-status-btn="passthrough"]')!;
    ptBtn.focus();
    expect(ptBtn.getAttribute("aria-expanded")).toBe("true");
    expect(p.mount.querySelector(".yui-status__detail .yui-status__label")?.textContent).toBe(
      "Click-through · Off in tray",
    );

    ptBtn.blur();
    vi.advanceTimersByTime(200);
    expect(ptBtn.getAttribute("aria-expanded")).toBe("false");
    expect(p.mount.querySelector(".yui-status__detail")).toBeNull();
  });

  it("reveals Rest on click and ends Rest early through End now, while keeping the voice click action", () => {
    const onEndRest = vi.fn();
    const rest = fakeRest({
      kind: "rest",
      choice: "morning",
      startedAt: Date.now(),
      endsAt: at(8, 0),
    });
    const p = setup({ screen: true, capture: true, withToggle: true, rest, onEndRest });
    p.voice.set("listening");
    flushFrames();

    const restBtn = p.mount.querySelector<HTMLButtonElement>('[data-status-btn="rest"]');
    expect(restBtn).not.toBeNull();

    // Voice keeps its own click action and overlay hit target.
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => p.mic()!.matches(sel))).toBe(true);
    p.mic()!.click();
    expect(p.onToggleVoice).toHaveBeenCalledTimes(1);

    // Clicking Rest reveals its detail with End now; clicking End now invokes onEndRest.
    restBtn!.click();
    expect(restBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => p.detail()!.matches(sel))).toBe(true);
    const endBtn = p.mount.querySelector<HTMLButtonElement>(
      ".yui-status__detail .yui-status__action",
    );
    expect(endBtn?.textContent).toBe("End now");
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => endBtn!.matches(sel))).toBe(true);
    endBtn!.click();
    expect(onEndRest).toHaveBeenCalledTimes(1);

    // A scheduled quiet span shows its detail without an End now action.
    rest.set({ kind: "quiet", endsAt: at(12, 0) });
    restBtn!.click();
    expect(p.mount.querySelector(".yui-status__detail .yui-status__label")?.textContent).toBe(
      "Quiet · until 12:00",
    );
    expect(p.mount.querySelector(".yui-status__detail .yui-status__action")).toBeNull();
  });

  it("auto-reveals a failure notice as a wrapped Danger segment, folds it to its Danger icon after --yui-dwell without resetting on unrelated renders, and keeps it available while a tool runs", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const onClick = vi.fn();
    const p = setup();
    p.statusLabel.showTool("web_search");
    flushFrames();

    p.notice.set({
      message: "Auth failed · check API key",
      action: { label: "Change key", onClick },
    });
    flushFrames();

    const failBtn = p.mount.querySelector<HTMLButtonElement>('[data-status-btn="failure"]');
    expect(failBtn).not.toBeNull();
    expect(p.root().classList.contains("has-failure")).toBe(true);
    expect(p.root().dataset.wrap).toBe("true");
    expect(failBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(p.mount.querySelector('[data-status-btn="tool"]')).not.toBeNull();
    expect(p.mount.querySelector(".yui-status__detail .yui-status__label")?.textContent).toBe(
      "Auth failed · check API key",
    );
    expect(p.mount.querySelector(".yui-status__detail .yui-status__action")?.textContent).toBe(
      "Change key",
    );
    expect(
      p.mount.querySelector<HTMLElement>(".yui-status__detail .yui-status__action")?.dataset
        .variant,
    ).toBe("link");

    // Unrelated renders mid-dwell must not reset the arrival fold timer.
    vi.advanceTimersByTime(3000);
    p.voice.set("listening");
    p.statusLabel.showTool("terminal");
    vi.advanceTimersByTime(1999);
    expect(failBtn!.getAttribute("aria-expanded")).toBe("true");
    vi.advanceTimersByTime(1);
    expect(failBtn!.getAttribute("aria-expanded")).toBe("false");
    expect(p.mount.querySelector(".yui-status__detail")).toBeNull();
    expect(p.root().dataset.wrap).toBeUndefined();
    expect(p.root().classList.contains("has-failure")).toBe(true);
    expect(p.mount.querySelector('[data-status-btn="failure"]')).not.toBeNull();

    // Clicking the Danger icon reveals the detail and action again while the tool is still running.
    failBtn!.click();
    expect(failBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(p.root().dataset.wrap).toBe("true");
    const act = p.mount.querySelector<HTMLButtonElement>(".yui-status__detail .yui-status__action");
    expect(act?.textContent).toBe("Change key");
    act!.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(p.notice.get()).toBeNull();
  });

  it("treats blocked mic and all-commands turn-off failure as Danger failure segments and renders all-commands as an unlocked padlock", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const turnOff = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("ipc failed"))
      .mockResolvedValueOnce(undefined);
    const allCommands = fakeAllCommands(true, turnOff);
    const p = setup({ withMicSettings: true, allCommands });

    // All-commands renders an unlocked padlock rather than the old warning triangle.
    const allBtn = p.mount.querySelector<HTMLButtonElement>('[data-status-btn="allCommands"]');
    expect(allBtn).not.toBeNull();
    expect(allBtn!.querySelector("[data-icon]")?.getAttribute("data-icon")).toBe("padlock");

    // Blocked mic arrives as a Danger failure segment with Open mic settings and folds after dwell.
    p.voice.set("error", "mic_denied");
    flushFrames();
    const micFailBtn = p.mount.querySelector<HTMLButtonElement>('[data-status-btn="failure"]');
    expect(micFailBtn).not.toBeNull();
    expect(micFailBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(p.mount.querySelector(".yui-status__detail .yui-status__label")?.textContent).toBe(
      "Mic blocked",
    );
    expect(p.mount.querySelector(".yui-status__detail .yui-status__action")?.textContent).toBe(
      "Open mic settings",
    );
    vi.advanceTimersByTime(5000);
    expect(micFailBtn!.getAttribute("aria-expanded")).toBe("false");
    micFailBtn!.click();
    p.mount.querySelector<HTMLButtonElement>(".yui-status__detail .yui-status__action")!.click();
    expect(p.onOpenMicSettings).toHaveBeenCalledTimes(1);
    expect(p.voice.get()).toMatchObject({ state: "error", detail: "mic_denied" });

    // All-commands turn-off failure arrives as a Danger failure segment with Try again.
    p.voice.set("idle");
    p.statusLabel.showTool("web_search");
    allBtn!.click();
    const offBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-off");
    expect(offBtn?.textContent).toBe("Turn off");
    offBtn!.click();
    await Promise.resolve();
    await Promise.resolve();
    flushFrames();

    const offFailBtn = p.mount.querySelector<HTMLButtonElement>('[data-status-btn="failure"]');
    expect(offFailBtn).not.toBeNull();
    expect(offFailBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(p.mount.querySelector(".yui-status__detail .yui-status__label")?.textContent).toBe(
      "Could not turn off. All commands is still on.",
    );
    const retryBtn = p.mount.querySelector<HTMLButtonElement>(
      ".yui-status__detail .yui-status__action",
    );
    expect(retryBtn?.textContent).toBe("Try again");
    retryBtn!.click();
    expect(turnOff).toHaveBeenCalledTimes(2);
  });

  it("keeps Click-through's tray hint as its revealed detail with no onset timer or overflow compaction", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const clickThrough = createFlagSettings(true);
    const p = setup({ clickThrough });
    p.voice.set("listening");
    flushFrames();

    vi.advanceTimersByTime(10_000);
    const ptBtn = p.mount.querySelector<HTMLButtonElement>('[data-status-btn="passthrough"]');
    expect(ptBtn).not.toBeNull();
    ptBtn!.click();
    expect(p.mount.querySelector(".yui-status__detail .yui-status__label")?.textContent).toBe(
      "Click-through · Off in tray",
    );
    expect(p.root().classList.contains("is-compact-siblings")).toBe(false);
    expect(p.root().classList.contains("is-truncate-passthrough")).toBe(false);
  });

  it("shows a closed notice as its icon alone until it is pressed", () => {
    const p = setup();
    p.notice.set({ message: "Voice server unreachable", closed: true });
    flushFrames();

    const icon = p.mount.querySelector<HTMLButtonElement>('[data-status-btn="failure"]');
    expect(icon?.getAttribute("aria-expanded")).toBe("false");
    icon?.click();
    flushFrames();
    expect(p.mount.querySelector(".yui-status__detail .yui-status__label")?.textContent).toBe(
      "Voice server unreachable",
    );
  });

  it("does not steal the open slot from a hovered or focused segment when a failure arrives, and keeps it open past --yui-dwell", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const rest = fakeRest({
      kind: "rest",
      choice: "morning",
      startedAt: Date.now(),
      endsAt: at(8, 0),
    });
    const p = setup({ rest, onEndRest: vi.fn() });

    // Hovering Rest keeps Rest open even when a failure arrives and past the failure dwell.
    p.hover("rest");
    expect(p.btn("rest")!.getAttribute("aria-expanded")).toBe("true");
    p.notice.set({
      message: "Auth failed · check API key",
      action: { label: "Change key", onClick: vi.fn() },
    });
    flushFrames();

    expect(p.btn("rest")!.getAttribute("aria-expanded")).toBe("true");
    expect(p.btn("failure")).not.toBeNull();
    expect(p.root().classList.contains("has-failure")).toBe(true);
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => p.detail()!.matches(sel))).toBe(true);
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => p.action()!.matches(sel))).toBe(true);

    vi.advanceTimersByTime(5000);
    expect(p.btn("rest")!.getAttribute("aria-expanded")).toBe("true");

    // Same while Rest holds keyboard focus.
    p.leave("rest");
    p.btn("rest")!.focus();
    p.notice.set({ message: "No response · check connection" });
    vi.advanceTimersByTime(5000);
    expect(p.btn("rest")!.getAttribute("aria-expanded")).toBe("true");

    // Hovering an auto-revealed failure holds it past --yui-dwell and folds after leave delay.
    p.btn("rest")!.blur();
    vi.advanceTimersByTime(200);
    p.notice.set({
      message: "Auth failed · check API key",
      action: { label: "Change key", onClick: vi.fn() },
    });
    expect(p.btn("failure")!.getAttribute("aria-expanded")).toBe("true");
    p.hover("failure");
    vi.advanceTimersByTime(5000);
    expect(p.btn("failure")!.getAttribute("aria-expanded")).toBe("true");
    p.leave("failure");
    vi.advanceTimersByTime(200);
    expect(p.btn("failure")!.getAttribute("aria-expanded")).toBe("false");
  });

  it("auto-reveals Click-through's tray hint for --yui-dwell when turned on, then folds to the cursor icon", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const clickThrough = createFlagSettings(false);
    const rest = fakeRest({
      kind: "rest",
      choice: "morning",
      startedAt: Date.now(),
      endsAt: at(8, 0),
    });
    const p = setup({ clickThrough, rest });

    clickThrough.setEnabled(true);
    flushFrames();
    expect(p.btn("passthrough")!.getAttribute("aria-expanded")).toBe("true");
    expect(p.label()?.textContent).toBe("Click-through · Off in tray");
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => p.detail()!.matches(sel))).toBe(true);

    // Unrelated renders mid-dwell must not reset the Click-through fold timer.
    vi.advanceTimersByTime(2500);
    p.screenSettings.setEnabled(true);
    vi.advanceTimersByTime(2499);
    expect(p.btn("passthrough")!.getAttribute("aria-expanded")).toBe("true");
    vi.advanceTimersByTime(1);
    expect(p.btn("passthrough")!.getAttribute("aria-expanded")).toBe("false");
    expect(p.detail()).toBeNull();
    expect(p.btn("passthrough")).not.toBeNull();

    // Turning Click-through off and back on while hovering another segment does not steal its slot.
    clickThrough.setEnabled(false);
    p.hover("rest");
    clickThrough.setEnabled(true);
    expect(p.btn("rest")!.getAttribute("aria-expanded")).toBe("true");
    expect(p.btn("passthrough")!.getAttribute("aria-expanded")).toBe("false");
  });

  it("gives the failure icon a short accessible name and title so role=status does not read the message twice", () => {
    const p = setup();
    p.notice.set({
      message: "Auth failed · check API key",
      action: { label: "Change key", onClick: vi.fn() },
    });
    flushFrames();

    const failBtn = p.btn("failure");
    expect(failBtn).not.toBeNull();
    expect(failBtn!.getAttribute("aria-label")).toBe("Something went wrong");
    expect(failBtn!.getAttribute("title")).toBe("Something went wrong");
    expect(p.label()?.textContent).toBe("Auth failed · check API key");
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => p.detail()!.matches(sel))).toBe(true);
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => p.action()!.matches(sel))).toBe(true);

    setLocale("ko");
    expect(failBtn!.getAttribute("aria-label")).toBe("문제가 생겼어요");
    expect(failBtn!.getAttribute("title")).toBe("문제가 생겼어요");

    setLocale("ja");
    expect(failBtn!.getAttribute("aria-label")).toBe("問題が起きました");
    expect(failBtn!.getAttribute("title")).toBe("問題が起きました");
  });
});

describe("the notebook of the noticing feature", () => {
  const ON: NoticingTell = {
    look: "on",
    text: "Remembering apps and windows",
    danger: false,
    menuOpen: false,
    coversScreen: true,
  };
  const REFUSED = {
    ...ON,
    look: "trouble",
    text: "The Google key was refused",
    danger: true,
    coversScreen: false,
  } as const;

  function noticing(first: NoticingTell | null, opts: Parameters<typeof setup>[0] = {}) {
    const p = setup(opts);
    let tell = first;
    let changed = (): void => {};
    const presses: string[] = [];
    p.statusLabel.setNoticing({
      get: () => tell,
      subscribe(cb) {
        changed = cb;
        return () => {};
      },
      onPress: (button) => void presses.push(button.dataset.statusBtn ?? ""),
    });
    flushFrames();
    const icon = () => p.btn("noticing")?.querySelector("svg")?.getAttribute("data-icon") ?? null;
    return {
      ...p,
      presses,
      icon,
      tell(next: NoticingTell | null) {
        tell = next;
        changed();
      },
    };
  }

  it("shows while noticing is on, reveals its words on hover, and leaves when it is switched off", () => {
    const p = noticing(ON);
    expect([p.icon(), p.detail(), p.btn("noticing")?.getAttribute("aria-label")]).toEqual([
      "note",
      null,
      "Remembering apps and windows",
    ]);

    p.hover("noticing");
    expect(p.label()?.textContent).toBe("Remembering apps and windows");

    p.tell(null);
    expect(p.root().classList.contains("is-visible")).toBe(false);
  });

  it.each([
    [
      "the paused notebook",
      { ...ON, look: "paused", text: "Paused", coversScreen: false },
      ["note-paused", "Paused", false],
    ],
    [
      "the plain edge of a trouble that only waits",
      { ...REFUSED, danger: false, text: "Today's free quota is used up" },
      ["note-fail", "Needs attention", false],
    ],
  ] as const)("draws %s", (_name, tell, expected) => {
    const p = noticing(tell);
    expect([
      p.icon(),
      p.btn("noticing")?.getAttribute("aria-label"),
      p.root().classList.contains("has-failure"),
    ]).toEqual(expected);
  });

  it("opens a new trouble with its fix, on the failure edge, then folds to the icon", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const onClick = vi.fn();
    const p = noticing(ON);

    p.tell({ ...REFUSED, action: { label: "Change key", onClick } });

    expect([
      p.icon(),
      p.btn("noticing")?.getAttribute("aria-label"),
      p.label()?.textContent,
      p.action()?.textContent,
      p.root().classList.contains("has-failure"),
      p.root().dataset.wrap,
    ]).toEqual([
      "note-fail",
      "Needs attention",
      "The Google key was refused",
      "Change key",
      true,
      "true",
    ]);
    p.action()?.click();
    expect(onClick).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(5000);
    expect([p.detail(), p.icon()]).toEqual([null, "note-fail"]);
  });

  it("opens its menu on a press, and shows no words while the menu is open", () => {
    const p = noticing(ON);
    const popup = () =>
      ["aria-haspopup", "aria-expanded"].map((name) => p.btn("noticing")?.getAttribute(name));
    expect(popup()).toEqual(["menu", "false"]);

    p.btn("noticing")?.click();
    p.tell({ ...ON, menuOpen: true });
    p.hover("noticing");

    expect([p.presses, popup(), p.detail()]).toEqual([["noticing"], ["menu", "true"], null]);
  });

  it("hides the eye only while noticing stands in for the screen changes", () => {
    const p = noticing(ON, { screen: true });
    const covered = p.screen();
    p.tell({ ...ON, look: "paused", coversScreen: false });
    expect([covered, p.screen()?.getAttribute("aria-label")]).toEqual([
      null,
      "Watching screen changes",
    ]);
  });

  it("draws the note-pic icon and shows a folded 5 s capture icon inside aria-live=off after a picture is read", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const PIC: NoticingTell = {
      ...ON,
      look: "pic",
      text: "Remembering apps and windows · with window pictures",
      lastPicture: null,
    };
    const p = noticing(PIC);
    const liveTextOutsideOff = (): string => {
      const clone = p.root().cloneNode(true) as HTMLElement;
      for (const off of clone.querySelectorAll('[aria-live="off"]')) off.remove();
      return (clone.textContent ?? "").trim();
    };
    const before = liveTextOutsideOff();
    expect([p.icon(), p.btn("capture")]).toEqual(["note-pic", null]);

    p.tell({ ...PIC, lastPicture: { app: "VS Code", at: Date.now() } });
    const seg = p.seg("capture");
    const capBtn = p.btn("capture");
    expect([
      seg?.getAttribute("aria-live"),
      capBtn?.getAttribute("aria-expanded"),
      capBtn?.querySelector(".yui-status__capture-dot"),
      p.detail(),
      liveTextOutsideOff(),
    ]).toEqual(["off", "false", null, null, before]);

    capBtn?.focus();
    expect([
      capBtn?.getAttribute("aria-expanded"),
      p.label()?.textContent,
      liveTextOutsideOff(),
    ]).toEqual(["true", "Last picture: VS Code, just now", before]);

    vi.advanceTimersByTime(5000);
    expect([p.btn("capture") !== null, p.label()?.textContent]).toEqual([
      true,
      "Last picture: VS Code, just now",
    ]);

    capBtn?.blur();
    expect([p.btn("capture"), liveTextOutsideOff()]).toEqual([null, before]);

    p.tell({ ...PIC, lastPicture: { app: "Safari", at: Date.now() + 10 } });
    p.hover("capture");
    vi.advanceTimersByTime(5000);
    expect(p.btn("capture")).not.toBeNull();
    window.dispatchEvent(new Event("blur"));
    expect(p.btn("capture")).toBeNull();
  });

  it("adds no second capture icon while the every-message sign or its Undo shows", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const PIC: NoticingTell = {
      ...ON,
      look: "pic",
      text: "Remembering apps and windows · with window pictures",
      lastPicture: null,
    };
    const p = noticing(PIC, { capture: true });
    p.settings.setSource({ kind: "front_window" });

    p.tell({ ...PIC, lastPicture: { app: "VS Code", at: Date.now() } });
    expect([
      p.mount.querySelectorAll('[data-status-btn="capture"]').length,
      p.seg("capture")?.getAttribute("aria-live"),
      p.btn("capture")?.querySelector(".yui-status__capture-dot") !== null,
    ]).toEqual([1, null, true]);

    p.btn("capture")!.click();
    p.actions()[0]!.click();
    p.tell({ ...PIC, lastPicture: { app: "Safari", at: Date.now() + 1 } });
    expect([
      p.mount.querySelectorAll('[data-status-btn="capture"]').length,
      p.label()?.textContent,
      p.actions().map((b) => b.textContent),
    ]).toEqual([1, "Screen with each message turned off", ["Undo"]]);
  });
});
