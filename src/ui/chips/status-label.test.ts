// @vitest-environment jsdom
/**
 * The status label: the capture, voice and tool tells in one label at the top of the character
 * window. It draws the state its three sources report and decides nothing.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./status-label.css", () => ({}));

import { createScreenshotSettings } from "../../settings/capture/screenshot-settings";
import { createFlagSettings } from "../../settings/persisted-store";
import type { RestState } from "../../settings/rest/rest-choices";
import { setLocale, t } from "../i18n";
import { screenBlockedNotice } from "../notices/screen-blocked";
import { INTERACTIVE_OVERLAY_SELECTORS } from "../surfaces/interactive-overlay";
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

function fakeRest(initial: RestState | null) {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    rest: () => current,
    subscribeRest: (cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    set(next: RestState | null) {
      current = next;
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
  } = {},
) {
  const rest = opts.rest;
  const clickThrough = opts.clickThrough;
  const allCommands = opts.allCommands;
  const notice = fakeNotice();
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
    ...(opts.withToggle ? { onToggleVoice } : {}),
    ...(opts.withMicSettings ? { onOpenMicSettings } : {}),
    ...(opts.onEndRest ? { onEndRest } : {}),
    ...(rest ? { rest } : {}),
    ...(clickThrough ? { clickThrough } : {}),
    ...(allCommands ? { allCommands } : {}),
  } as Parameters<typeof createStatusLabel>[0]);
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
    notice,
    action: () => mount.querySelector<HTMLButtonElement>(".yui-status__action"),
    root: () => q<HTMLElement>(".yui-status"),
    screen: () => mount.querySelector<HTMLButtonElement>(".yui-status__screen"),
    capture: () => q<HTMLButtonElement>(".yui-status__capture"),
    mic: () => q<HTMLButtonElement>(".yui-status__voice"),
    sep: () => q<HTMLElement>(".yui-status__sep"),
    dndSep: () => q<HTMLElement>(".yui-status__sep[data-dnd]"),
    dot: () => q<HTMLElement>(".yui-status__dot"),
    label: () => q<HTMLElement>(".yui-status__label"),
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

function expectSegmentHidden(p: StatusLabelHarness): void {
  expect(p.sep().hidden).toBe(true);
  expect(p.dot().hidden).toBe(true);
  expect(p.label().hidden).toBe(true);
}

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
  ] as const)("reads %s as a still segment, and hides with nothing else once it ends", (_name, state, text) => {
    const rest = fakeRest(state);
    const p = setup({ rest });

    expect(p.root().hidden).toBe(false);
    expect(p.mount.querySelector(".yui-status__dnd")!.textContent).toBe(text);
    expectSegmentHidden(p);

    rest.set(null);
    opacityTransitionEnd(p.root());
    expect(p.root().hidden).toBe(true);
  });
});

describe("status label — capture only", () => {
  it("shows the capture button alone, named by the watching label", () => {
    const p = setup({ capture: true });

    expect(p.root().hidden).toBe(false);
    expect(p.root().classList.contains("is-visible")).toBe(true);
    expect(p.capture().hidden).toBe(false);
    expect(p.capture().getAttribute("aria-label")).toBe(t("capture.watching"));
    expect(p.capture().querySelector(".yui-status__capture-dot")).not.toBeNull();
    expect(p.mic().hidden).toBe(true);
    expectSegmentHidden(p);
  });

  it("opens settings from the capture button", () => {
    const p = setup({ capture: true });
    p.capture().click();
    expect(p.onOpenSettings).toHaveBeenCalledTimes(1);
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
});

describe("status label — screen watch", () => {
  it("shows the screen-watch eye button when enabled while keeping capture hidden", () => {
    const p = setup();
    p.screenSettings.setEnabled(true);
    flushFrames();

    expect(p.root().hidden).toBe(false);
    expect(p.root().classList.contains("is-visible")).toBe(true);
    const screenBtn = p.screen();
    expect(screenBtn).not.toBeNull();
    expect(screenBtn!.hidden).toBe(false);
    expect(screenBtn!.getAttribute("aria-label")).toBe("Watching screen changes");
    expect(p.capture().hidden).toBe(true);
    expectSegmentHidden(p);
  });

  it("opens Proactive settings from the screen button and default settings from capture", () => {
    const p = setup({ screen: true, capture: true });
    const screenBtn = p.screen();
    expect(screenBtn).not.toBeNull();

    screenBtn!.click();
    expect(p.onOpenSettings).toHaveBeenCalledTimes(1);
    expect(p.onOpenSettings).toHaveBeenCalledWith("react");

    p.capture().click();
    expect(p.onOpenSettings).toHaveBeenCalledTimes(2);
    expect(p.onOpenSettings.mock.calls[1]).toEqual([]);
  });

  it("hides the screen button while another tell stays, and leaves the status label once off alone", () => {
    const p = setup({ screen: true, capture: true });
    const screenBtn = p.screen();
    expect(screenBtn).not.toBeNull();
    expect(screenBtn!.hidden).toBe(false);

    p.screenSettings.setEnabled(false);
    expect(screenBtn!.hidden).toBe(true);
    expect(p.root().classList.contains("is-visible")).toBe(true);

    p.screenSettings.setEnabled(true);
    p.settings.setEnabled(false);
    expect(screenBtn!.hidden).toBe(false);

    p.screenSettings.setEnabled(false);
    expect(p.root().classList.contains("is-visible")).toBe(false);
    opacityTransitionEnd(p.root());
    expect(p.root().hidden).toBe(true);
  });

  it("shows separators before voice/tool and before Rest while screen watch is on", () => {
    const rest = fakeRest({
      kind: "focus",
      choice: "focus_25",
      startedAt: Date.now(),
      endsAt: Date.now() + 1_500_000,
    });
    const p = setup({ screen: true, rest });

    expect(p.dndSep().hidden).toBe(false);

    p.statusLabel.showTool("web_search");
    expect(p.sep().hidden).toBe(false);

    p.statusLabel.hideTool();
    p.voice.set("listening");
    expect(p.sep().hidden).toBe(false);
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
  it("shows the mic, separator, dot and the state label for each visible state", () => {
    const p = setup();
    for (const state of ["listening", "asr", "fired", "error"] as const) {
      p.voice.set(state);
      expect(p.root().hidden).toBe(false);
      expect(p.mic().hidden).toBe(false);
      expect(p.sep().hidden).toBe(false);
      expect(p.dot().hidden).toBe(false);
      expect(p.dot().dataset.voice).toBe(state);
      expect(p.label().hidden).toBe(false);
      expect(p.label().textContent).toBe(t(`voice.state.${state}`));
      expect(p.mic().getAttribute("aria-label")).toBe(
        t("aria.voice_input", { label: t(`voice.state.${state}`) }),
      );
    }
  });

  it("re-renders its labels when the locale changes without a remount", () => {
    const p = setup({ capture: true });
    p.voice.set("listening");

    setLocale("ko");

    expect(p.label().textContent).toBe(t("voice.state.listening"));
    expect(p.capture().getAttribute("aria-label")).toBe(t("capture.watching"));
  });

  it("stays click-through while no notice offers an action", () => {
    const p = setup();
    for (const [state, detail] of [
      ["error", "network_drop"],
      ["listening", undefined],
      ["asr", undefined],
      ["fired", undefined],
    ] as const) {
      p.voice.set(state, detail);
      expect(p.matchAny()).toBeNull();
    }

    p.root().click();
    p.mic().click();
    expect(p.onOpenSettings).not.toHaveBeenCalled();
    expect(p.voice.get()).toMatchObject({ state: "fired" });
  });
});

describe("status label — voice error with the server's message", () => {
  it("reads the message in place of the state label", () => {
    const p = setup();
    p.voice.set("error", "network_drop", "rate limit reached");

    expect(p.dot().dataset.voice).toBe("error");
    expect(p.label().textContent).toBe("rate limit reached");
    expect(p.root().dataset.message).toBe("true");
  });

  it("marks only the message label, not the state labels", () => {
    const p = setup();
    p.voice.set("error", "network_drop");
    expect(p.root().dataset.message).toBeUndefined();

    p.voice.set("error", "network_drop", "rate limit reached");
    p.voice.set("listening");
    expect(p.root().dataset.message).toBeUndefined();
  });

  it("goes back to the state label when the next state carries no message", () => {
    const p = setup();
    p.voice.set("error", "network_drop", "rate limit reached");
    p.voice.set("listening");

    expect(p.label().textContent).toBe(t("voice.state.listening"));
  });
});

describe("status label — mic cause labels", () => {
  it.each([
    ["mic_denied", "Mic blocked"],
    ["no_mic", "No mic"],
    ["mic_unavailable", "Mic unavailable"],
  ])("shows the %s cause as %s and keeps it plain text", (code, label) => {
    const p = setup();
    p.voice.set("error", code);

    expect(p.label().textContent).toBe(label);
    expect(p.mic().getAttribute("aria-label")).toBe(t("aria.voice_input", { label }));
    expect(p.dot().dataset.voice).toBe("error");
  });

  it("localizes the cause", () => {
    const p = setup();
    p.voice.set("error", "mic_denied");

    setLocale("ko");

    expect(p.label().textContent).toBe(t("voice.error.mic_denied"));
    expect(p.label().textContent).not.toBe("Mic blocked");
  });
});

describe("status label — Open mic settings", () => {
  it("offers the action beside Mic blocked and opens the pane without touching the mic", () => {
    const p = setup({ withMicSettings: true });
    p.voice.set("error", "mic_denied");
    flushFrames();

    expect(p.label().textContent).toBe("Mic blocked");
    expect(p.action()?.textContent).toBe("Open mic settings");
    expect(p.matchAny()).toBe(p.action());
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

  it.each(["no_mic", "mic_unavailable"])("offers nothing beside %s", (code) => {
    const p = setup({ withMicSettings: true });
    p.voice.set("error", code);

    expect(p.action()?.hidden).toBe(true);
    expect(p.matchAny()).toBeNull();
  });

  it("offers nothing without the opener, which only the desktop app on macOS gets", () => {
    const p = setup();
    p.voice.set("error", "mic_denied");

    expect(p.label().textContent).toBe("Mic blocked");
    expect(p.action()?.hidden).toBe(true);
  });
});

describe("status label — voice toggle", () => {
  it("calls onToggleVoice from the mic button while the voice is live", () => {
    const p = setup({ withToggle: true });
    p.voice.set("listening");

    p.label().click();
    expect(p.onToggleVoice).not.toHaveBeenCalled();

    p.mic().click();

    expect(p.onToggleVoice).toHaveBeenCalledTimes(1);
    expect(p.mic().tabIndex).toBe(0);
  });

  it("does nothing on a mic click without the option", () => {
    const p = setup();
    p.voice.set("listening");

    p.mic().click();

    expect(p.onToggleVoice).not.toHaveBeenCalled();
    expect(p.mic().tabIndex).toBe(-1);
  });
});

describe("status label — no capture setting", () => {
  it("renders no capture button at all", () => {
    const p = setup({ withCaptureSetting: false });
    p.voice.set("listening");

    expect(p.mount.querySelector(".yui-status__capture")).toBeNull();
    expect(p.mic().hidden).toBe(false);
    expect(p.sep().hidden).toBe(false);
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
    expect(p.label().textContent).toBe("Auth failed · check API key");
    expect(p.action()?.textContent).toBe("Change key");
    expect(p.action()?.type).toBe("button");
    expect(p.matchAny()).toBe(p.action());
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

  it("shows a notice with no action as plain text that stays click-through", () => {
    const p = setup();

    p.notice.set({ message: "No response · check connection" });

    expect(p.label().textContent).toBe("No response · check connection");
    expect(p.action()?.hidden).toBe(true);
    expect(p.matchAny()).toBeNull();
  });

  it("leaves the mic's state alone and gives the label back when the notice goes", () => {
    const p = setup();
    p.voice.set("listening");

    p.notice.set({ message: "Auth failed · check API key" });
    expect(p.label().textContent).toBe("Auth failed · check API key");
    expect(p.voice.get().state).toBe("listening");
    expect(p.mic().dataset.voice).toBe("listening");

    p.notice.set(null);
    expect(p.label().textContent).toBe("Listening…");
  });

  it.each([
    ["action click", (p: StatusLabelHarness) => p.action()!.click()],
    ["notice.clear()", (p: StatusLabelHarness) => p.notice.clear()],
  ])("sets data-wrap on a wrapped notice and preserves it through fade-out after %s", (_name, dismiss) => {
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

  it("clears data-wrap when replaced by a non-wrap notice or overridden by showTool", () => {
    const p = setup();

    p.notice.set({
      message: "Usage limit reached · try again later",
      action: { label: "Stop starting conversations", onClick: vi.fn() },
      wrap: true,
    });
    flushFrames();
    expect(p.root().dataset.wrap).toBe("true");

    p.notice.set({ message: "Auth failed · check API key" });
    expect(p.root().dataset.wrap).toBeUndefined();

    p.notice.set({
      message: "Usage limit reached · try again later",
      action: { label: "Stop starting conversations", onClick: vi.fn() },
      wrap: true,
    });
    expect(p.root().dataset.wrap).toBe("true");

    p.statusLabel.showTool("web_search");
    expect(p.root().dataset.wrap).toBeUndefined();

    p.statusLabel.hideTool();
    expect(p.root().dataset.wrap).toBe("true");
  });
});

describe("status label — screen recording blocked", () => {
  it("shows the blocked notice with its action once a tool segment clears", () => {
    const p = setup();
    const openPane = vi.fn();

    p.statusLabel.showTool("look");
    p.notice.set(screenBlockedNotice(openPane));
    flushFrames();
    expect(p.label().textContent).toBe("Looking…");

    p.statusLabel.hideTool();
    flushFrames();

    expect(p.label().textContent).toBe("Screen recording blocked");
    expect(p.action()?.textContent).toBe("Open screen settings");
    p.action()!.click();
    expect(openPane).toHaveBeenCalledOnce();
  });

  it("shows the blocked notice without an action where no pane can open", () => {
    const p = setup();

    p.notice.set(screenBlockedNotice());
    flushFrames();

    expect(p.label().textContent).toBe("Screen recording blocked");
    expect(p.action()?.hidden).toBe(true);
  });
});

describe("status label — tool running", () => {
  it("shows the pulsing ash dot and the tool label", () => {
    const p = setup();
    p.statusLabel.showTool("web_search");
    flushFrames();

    expect(p.root().hidden).toBe(false);
    expect(p.root().classList.contains("is-visible")).toBe(true);
    expect(p.dot().hidden).toBe(false);
    expect(p.dot().dataset.tool).toBe("running");
    expect(p.dot().dataset.voice).toBeUndefined();
    expect(p.label().textContent).toBe("Searching…");
    expect(p.sep().hidden).toBe(true);
  });

  it("overrides the voice label while the mic keeps showing the voice state", () => {
    const p = setup();
    p.voice.set("error", "network_drop");
    p.statusLabel.showTool("web_search");

    expect(p.label().textContent).toBe("Searching…");
    expect(p.dot().dataset.tool).toBe("running");
    expect(p.dot().dataset.voice).toBeUndefined();
    expect(p.mic().hidden).toBe(false);
    expect(p.mic().dataset.voice).toBe("error");
    expect(p.sep().hidden).toBe(false);
  });
});

describe("status label — turn tool status", () => {
  it("shows a running tool, marks it failed, and clears it on any other state", () => {
    const p = setup({ capture: true });
    applyToolStatus(p.statusLabel, { state: "running", tool_id: "web_search" });
    flushFrames();
    expect(p.dot().dataset.tool).toBe("running");
    expect(p.label().textContent).toBe("Searching…");

    applyToolStatus(p.statusLabel, { state: "failed" });
    expect(p.dot().dataset.tool).toBe("failed");

    applyToolStatus(p.statusLabel, { state: "error" });
    flushFrames();
    expectSegmentHidden(p);
  });
});

describe("status label — tool done", () => {
  it("turns the dot into the check and keeps the tool label", () => {
    const p = setup();
    p.statusLabel.showTool("web_search");
    p.statusLabel.finishTool();

    expect(p.dot().dataset.tool).toBe("done");
    expect(p.label().textContent).toBe("Searching…");
  });

  it("holds done for 1500ms, then falls back to the capture-only status label", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = setup({ capture: true });
    p.statusLabel.showTool("web_search");
    flushFrames();
    p.statusLabel.finishTool();

    vi.advanceTimersByTime(1499);
    expect(p.dot().dataset.tool).toBe("done");
    vi.advanceTimersByTime(1);

    expect(p.root().hidden).toBe(false);
    expect(p.capture().hidden).toBe(false);
    expectSegmentHidden(p);
  });

  it("falls back to the voice segment when the voice is live", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = setup();
    p.voice.set("listening");
    p.statusLabel.showTool("web_search");
    p.statusLabel.finishTool();
    vi.advanceTimersByTime(1500);

    expect(p.dot().dataset.tool).toBeUndefined();
    expect(p.dot().dataset.voice).toBe("listening");
    expect(p.label().textContent).toBe(t("voice.state.listening"));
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

    expect(p.dot().dataset.tool).toBeUndefined();
    expectSegmentHidden(p);
  });

  it("finishTool is a no-op with no tool showing", () => {
    const p = setup();
    p.statusLabel.finishTool();
    expect(p.dot().dataset.tool).toBeUndefined();
    expect(p.root().hidden).toBe(true);
  });

  it("finishTool(true) marks the segment failed and holds it like done", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const p = setup({ capture: true });
    p.statusLabel.showTool("body_action");
    flushFrames();
    p.statusLabel.finishTool(true);

    expect(p.dot().dataset.tool).toBe("failed");
    expect(p.label().textContent).toBe("Body action…");
    vi.advanceTimersByTime(1499);
    expect(p.dot().dataset.tool).toBe("failed");
    vi.advanceTimersByTime(1);

    expect(p.root().hidden).toBe(false);
    expect(p.capture().hidden).toBe(false);
    expectSegmentHidden(p);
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

    expect(p.dot().dataset.tool).toBe("running");
    expect(p.label().textContent).toBe("Using a terminal…");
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
    const dot = p.dot();
    p.statusLabel.showTool("web_search");
    p.statusLabel.finishTool();
    p.statusLabel.dispose();
    p.statusLabel.showTool("terminal");
    vi.advanceTimersByTime(2600);

    expect(dot.dataset.tool).toBe("done");
    expect(root.isConnected).toBe(false);
  });
});

describe("status label — Click-through", () => {
  it("shows the 5 s exit hint when Click-through turns on, then Click-through, and hides when turned off", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const clickThrough = createFlagSettings(false);
    const p = setup({ clickThrough });

    clickThrough.setEnabled(true);
    flushFrames();

    expect(p.root().hidden).toBe(false);
    expect(p.mount.querySelector<HTMLElement>(".yui-status__passthrough")?.hidden).toBe(false);
    expect(p.mount.querySelector(".yui-status__passthrough-label")?.textContent).toBe(
      "Click-through · Off in tray",
    );
    expectSegmentHidden(p);

    vi.advanceTimersByTime(4999);
    expect(p.mount.querySelector(".yui-status__passthrough-label")?.textContent).toBe(
      "Click-through · Off in tray",
    );

    vi.advanceTimersByTime(1);
    expect(p.mount.querySelector(".yui-status__passthrough-label")?.textContent).toBe(
      "Click-through",
    );

    clickThrough.setEnabled(false);
    opacityTransitionEnd(p.root());
    expect(p.root().hidden).toBe(true);
  });

  it("drops sibling text when listening and Click-through hit the pill width limit, keeping Click-through whole", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const clickThrough = createFlagSettings(false);
    const p = setup({ clickThrough });
    p.voice.set("listening");
    flushFrames();

    Object.defineProperty(p.label(), "scrollWidth", { value: 94, configurable: true });
    Object.defineProperty(p.label(), "clientWidth", { value: 37, configurable: true });

    clickThrough.setEnabled(true);
    flushFrames();

    expect(p.root().classList.contains("is-compact-siblings")).toBe(true);
    expect(p.mount.querySelector(".yui-status__passthrough-label")?.textContent).toBe(
      "Click-through · Off in tray",
    );
    expect(p.mic().hidden).toBe(false);
    expect(p.dot().hidden).toBe(false);

    Object.defineProperty(p.label(), "clientWidth", { value: 94, configurable: true });
    vi.advanceTimersByTime(5000);

    expect(p.root().classList.contains("is-compact-siblings")).toBe(false);
    expect(p.mount.querySelector(".yui-status__passthrough-label")?.textContent).toBe(
      "Click-through",
    );
  });

  it("never hides a failed-turn notice or tool name at the width limit, shortening Click-through first", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const clickThrough = createFlagSettings(false);
    const p = setup({ clickThrough });
    p.notice.set({ message: "Auth failed · check API key" });
    flushFrames();

    Object.defineProperty(p.label(), "scrollWidth", { value: 200, configurable: true });
    Object.defineProperty(p.label(), "clientWidth", { value: 120, configurable: true });

    clickThrough.setEnabled(true);
    flushFrames();

    expect(p.root().classList.contains("is-compact-siblings")).toBe(false);
    expect(p.label().hidden).toBe(false);
    expect(p.label().textContent).toBe("Auth failed · check API key");
    expect(p.mount.querySelector(".yui-status__passthrough-label")?.textContent).toBe(
      "Click-through",
    );
    expect(p.root().classList.contains("is-truncate-passthrough")).toBe(true);

    p.notice.set(null);
    p.statusLabel.showTool("web_search");
    flushFrames();

    expect(p.root().classList.contains("is-compact-siblings")).toBe(false);
    expect(p.label().hidden).toBe(false);
    expect(p.label().textContent).toBe("Searching…");
    expect(p.mount.querySelector(".yui-status__passthrough-label")?.textContent).toBe(
      "Click-through",
    );
  });

  it("gives the collapsed Rest moon an accessible name equal to the dropped Rest text", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const at = (h: number, m: number) => new Date(2026, 10, 27, h, m).getTime();
    const rest = fakeRest({
      kind: "rest",
      choice: "morning",
      startedAt: Date.now(),
      endsAt: at(8, 0),
    });
    const clickThrough = createFlagSettings(false);
    const p = setup({ rest, clickThrough });

    const dndLbl = p.mount.querySelector<HTMLElement>(".yui-status__dnd-label")!;
    Object.defineProperty(dndLbl, "scrollWidth", { value: 160, configurable: true });
    Object.defineProperty(dndLbl, "clientWidth", { value: 90, configurable: true });

    clickThrough.setEnabled(true);
    flushFrames();

    const dnd = p.mount.querySelector<HTMLElement>(".yui-status__dnd")!;
    expect(p.root().classList.contains("is-compact-siblings")).toBe(true);
    expect(dnd.getAttribute("role")).toBe("img");
    expect(dnd.getAttribute("aria-label")).toBe("Resting · until 08:00");

    Object.defineProperty(dndLbl, "clientWidth", { value: 160, configurable: true });
    vi.advanceTimersByTime(5000);

    expect(p.root().classList.contains("is-compact-siblings")).toBe(false);
    expect(dnd.getAttribute("aria-label")).toBeNull();
  });

  it("restarts the 5 s exit hint on a second turn-on inside the dwell and clears the timer on dispose", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const clickThrough = createFlagSettings(false);
    const p = setup({ clickThrough });

    clickThrough.setEnabled(true);
    flushFrames();
    vi.advanceTimersByTime(3000);
    expect(p.mount.querySelector(".yui-status__passthrough-label")?.textContent).toBe(
      "Click-through · Off in tray",
    );

    clickThrough.setEnabled(false);
    clickThrough.setEnabled(true);
    flushFrames();

    vi.advanceTimersByTime(2000);
    expect(p.mount.querySelector(".yui-status__passthrough-label")?.textContent).toBe(
      "Click-through · Off in tray",
    );
    vi.advanceTimersByTime(2999);
    expect(p.mount.querySelector(".yui-status__passthrough-label")?.textContent).toBe(
      "Click-through · Off in tray",
    );
    vi.advanceTimersByTime(1);
    expect(p.mount.querySelector(".yui-status__passthrough-label")?.textContent).toBe(
      "Click-through",
    );

    clickThrough.setEnabled(false);
    clickThrough.setEnabled(true);
    const root = p.root();
    p.statusLabel.dispose();
    vi.advanceTimersByTime(5000);
    expect(vi.getTimerCount()).toBe(0);
    expect(root.isConnected).toBe(false);
  });
});

describe("status label — Allow all commands", () => {
  it("rests as the warning-triangle icon alone and reveals All commands on and Turn off on click, hiding on Escape when focus is inside", async () => {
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
    const iconBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-btn");
    expect(iconBtn).not.toBeNull();
    expect(iconBtn!.getAttribute("aria-label")).toBe("All commands on");
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("false");
    expect(p.mount.querySelector(".yui-status__allow-all-label")).toBeNull();
    expect(p.mount.querySelector(".yui-status__allow-all-off")).toBeNull();
    expect(p.matchAny()).toBe(iconBtn);

    // Click reveals the detail beside the icon; a second click keeps it shown.
    iconBtn!.click();
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(p.mount.querySelector(".yui-status__allow-all-label")?.textContent).toBe(
      "All commands on",
    );
    const offBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-off");
    expect(offBtn).not.toBeNull();
    expect(offBtn!.textContent).toBe("Turn off");
    expect(
      INTERACTIVE_OVERLAY_SELECTORS.some((sel) =>
        p.mount.querySelector<HTMLElement>(".yui-status__allow-all-detail")?.matches(sel),
      ),
    ).toBe(true);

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

    const wrap = p.mount.querySelector<HTMLElement>(".yui-status__allow-all");
    const iconBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-btn");
    expect(wrap).not.toBeNull();
    expect(iconBtn).not.toBeNull();
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("false");

    // Hover opens immediately and hides after 200 ms (--yui-dur fallback) on pointer leave.
    wrap!.dispatchEvent(new Event("pointerenter"));
    expect(iconBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(p.mount.querySelector(".yui-status__allow-all-label")?.textContent).toBe(
      "All commands on",
    );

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

    const wrap = p.mount.querySelector<HTMLElement>(".yui-status__allow-all");
    const iconBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-btn");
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

    const wrap = p.mount.querySelector<HTMLElement>(".yui-status__allow-all");
    const iconBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-btn");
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

    const wrap = p.mount.querySelector<HTMLElement>(".yui-status__allow-all");
    const iconBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-btn");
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

    const wrap = p.mount.querySelector<HTMLElement>(".yui-status__allow-all");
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

  it("compacts the cue to a clickable warning triangle button while a tool runs and turns off on click", () => {
    const allCommands = fakeAllCommands(true);
    const p = setup({ allCommands });
    p.statusLabel.showTool("web_search");
    flushFrames();

    const compactBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-btn");
    expect(compactBtn).not.toBeNull();
    expect(compactBtn!.hidden).toBe(false);
    expect(compactBtn!.getAttribute("aria-label")).toBe(
      "Warning: all commands on for this session. Click to turn off.",
    );
    expect(p.mount.querySelector(".yui-status__allow-all-off")).toBeNull();
    expect(p.label().textContent).toBe("Searching…");
    expect(p.matchAny()).toBe(compactBtn);

    compactBtn!.click();
    expect(allCommands.turnOff).toHaveBeenCalledTimes(1);
  });

  it("shows the turn-off failure notice with Try again when turnOff rejects, and retries on click", async () => {
    const turnOff = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("ipc failed"))
      .mockResolvedValueOnce(undefined);
    const allCommands = fakeAllCommands(true, turnOff);
    const p = setup({ allCommands });

    const iconBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-btn");
    expect(iconBtn).not.toBeNull();
    iconBtn!.click();
    const offBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-off");
    expect(offBtn).not.toBeNull();
    offBtn!.click();
    await Promise.resolve();
    await Promise.resolve();
    flushFrames();

    expect(p.label().textContent).toBe("Could not turn off. All commands is still on.");
    expect(p.action()?.textContent).toBe("Try again");
    expect(p.root().dataset.wrap).toBe("true");
    expect(p.action()?.hidden).toBe(false);

    p.action()!.click();
    expect(turnOff).toHaveBeenCalledTimes(2);
  });

  it("calls turnOff again when the cue's control is clicked a second time after a failed Turn off", async () => {
    const turnOff = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("ipc failed"))
      .mockResolvedValueOnce(undefined);
    const allCommands = fakeAllCommands(true, turnOff);
    const p = setup({ allCommands });

    const iconBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-btn");
    expect(iconBtn).not.toBeNull();
    iconBtn!.click();
    const offBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-off");
    expect(offBtn).not.toBeNull();
    offBtn!.click();
    await Promise.resolve();
    await Promise.resolve();
    flushFrames();

    const compactBtn = p.mount.querySelector<HTMLButtonElement>(".yui-status__allow-all-btn");
    expect(compactBtn).not.toBeNull();
    compactBtn!.click();

    expect(turnOff).toHaveBeenCalledTimes(2);
    expect(p.label().hidden).toBe(true);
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

  it("reveals Rest on click and ends Rest early through End now, while keeping screen watch, capture and voice click actions", () => {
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

    // Screen watch, capture and voice keep their own click actions and overlay hit targets.
    p.screen()!.click();
    expect(p.onOpenSettings).toHaveBeenCalledWith("react");
    p.capture().click();
    expect(p.onOpenSettings).toHaveBeenCalledTimes(2);
    expect(INTERACTIVE_OVERLAY_SELECTORS.some((sel) => p.mic().matches(sel))).toBe(true);
    p.mic().click();
    expect(p.onToggleVoice).toHaveBeenCalledTimes(1);

    // Clicking Rest reveals its detail with End now; clicking End now invokes onEndRest.
    restBtn!.click();
    expect(restBtn!.getAttribute("aria-expanded")).toBe("true");
    const endBtn = p.mount.querySelector<HTMLButtonElement>(
      ".yui-status__detail .yui-status__action",
    );
    expect(endBtn?.textContent).toBe("End now");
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
    expect(allBtn!.innerHTML).toContain('x="5" y="11" width="14" height="10"');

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
});
