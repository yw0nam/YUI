/** wire-noticing-question.test.ts — the one-time noticing question over fake surfaces that record what the bubble shows. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wireLoginQuestion } from "../../../features/start-at-login";
import type { LoginItemState } from "../../../features/start-at-login/io/login-item";
import type { SpeechAction } from "../../../io/bridge/message/message-remote";
import { setLocale } from "../../../ui/i18n";
import { wireNoticingQuestion } from "./wire-noticing-question";

const LINE =
  "Want me to remember which apps and windows you had open?\nApp names and window titles are sent to an outside AI you choose.";
const QUESTION = [LINE, "[Open settings] [No thanks]"];
const ANSWERED = "You can turn it on anytime in Settings › Talk first.";

const wired: { dispose(): void }[] = [];

beforeEach(() => {
  setLocale("en");
  vi.useFakeTimers();
});

afterEach(() => {
  for (const question of wired.splice(0)) question.dispose();
  vi.useRealTimers();
});

/** A device whose login question reads its own mayShow and whose noticing question asks it. */
function device(
  state: {
    loginAskedBefore?: boolean;
    loginState?: LoginItemState;
    /** Whether the controls hint and pointer line were seen before this start. */
    introducedBefore?: boolean;
    noticingOn?: boolean;
  } = {},
) {
  /** What the bubble showed, in order: each line, its buttons, and a hide by the question. */
  const bubble: string[] = [];
  const opened: string[] = [];
  const listeners = new Set<(shown: boolean) => void>();
  let buttons: readonly SpeechAction[] = [];
  let line = "";
  let onScreen = true;
  // As the bubble reports: a show once it is up, a hide just before it goes.
  const report = (shown: boolean): void => {
    if (shown) onScreen = true;
    for (const cb of listeners) cb(shown);
    onScreen = shown;
  };
  const loginAskedBefore = state.loginAskedBefore ?? false;
  const world = {
    asked: false,
    free: true,
    chatOnBubble: true,
    loginState: state.loginState ?? "on",
    noticingOn: state.noticingOn ?? false,
  };
  const quietSurfaces = {
    onShown: () => () => {},
    isOnScreen: () => true,
    beginSpeech() {},
    pushSpeech() {},
    endSpeech() {},
    showSpeechActions() {},
    hideSpeech() {},
  };
  const loginQuestion = wireLoginQuestion({
    surfaces: quietSurfaces,
    loginItem: {
      read: async () => world.loginState,
      set: async () => world.loginState,
    },
    os: "macos",
    introducedBefore: state.introducedBefore ?? true,
    asked: () => loginAskedBefore,
    markAsked: () => {},
    isFree: () => true,
    isChatOnBubble: () => true,
    openSettings: () => {},
  });
  wired.push(loginQuestion);
  const start = (): void => {
    wired.push(
      wireNoticingQuestion({
        surfaces: {
          onShown(cb) {
            listeners.add(cb);
            return () => listeners.delete(cb);
          },
          isOnScreen: () => onScreen,
          beginSpeech() {
            line = "";
            buttons = [];
            report(true);
          },
          pushSpeech(text) {
            line += text;
          },
          endSpeech() {
            bubble.push(line);
          },
          showSpeechActions(actions) {
            buttons = actions;
            bubble.push(actions.map((action) => `[${action.label}]`).join(" "));
          },
          hideSpeech() {
            buttons = [];
            bubble.push("(hidden)");
            report(false);
          },
        },
        loginQuestion,
        noticingOn: () => world.noticingOn,
        asked: () => world.asked,
        markAsked: () => {
          world.asked = true;
        },
        isFree: () => world.free,
        isChatOnBubble: () => world.chatOnBubble,
        openSettings: (page, focus) => opened.push(`${page} ${focus}`),
      }),
    );
  };
  start();
  return {
    bubble,
    opened,
    world,
    restart: start,
    bubbleLeaves: () => report(false),
    async settle() {
      report(true);
      report(false);
      await vi.advanceTimersByTimeAsync(1000);
    },
    async press(label: string) {
      buttons.find((button) => button.label === label)?.onClick();
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

describe("wireNoticingQuestion", () => {
  it("asks 1000 ms after her bubble left, and never again on this device", async () => {
    const yui = device();

    yui.bubbleLeaves();
    await vi.advanceTimersByTimeAsync(999);
    expect(yui.bubble).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(yui.bubble).toEqual(QUESTION);
    expect(yui.world.asked).toBe(true);

    await yui.settle();
    const shown = [...yui.bubble];
    yui.restart();
    await yui.settle();
    expect(yui.bubble).toEqual(shown);
  });

  it("does not ask while noticing is on, and asks once it is off", async () => {
    const yui = device({ noticingOn: true });

    await yui.settle();
    expect(yui.bubble).toEqual([]);
    expect(yui.world.asked).toBe(false);

    yui.world.noticingOn = false;
    await yui.settle();
    expect(yui.bubble).toEqual(QUESTION);
    expect(yui.world.asked).toBe(true);
  });

  it("does not ask in the login question's start, and asks the next start once it cannot show", async () => {
    const yui = device({ loginAskedBefore: false, loginState: "off" });

    await yui.settle();
    expect(yui.bubble).toEqual([]);
    expect(yui.world.asked).toBe(false);

    yui.world.loginState = "on";
    await yui.settle();
    expect(yui.bubble).toEqual([]);
    expect(yui.world.asked).toBe(false);

    yui.restart();
    await yui.settle();
    expect(yui.bubble).toEqual(QUESTION);
  });

  it.each<[string, boolean, LoginItemState]>([
    ["the login question was answered before this start", true, "off"],
    ["start at login is already on", false, "on"],
    ["start at login is not supported", false, "unsupported"],
    ["start at login is unavailable", false, "unavailable"],
    ["start at login is blocked", false, "blocked"],
  ])("asks when %s", async (_name, loginAskedBefore, loginState) => {
    const yui = device({ loginAskedBefore, loginState });

    await yui.settle();
    expect(yui.bubble).toEqual(QUESTION);
    expect(yui.world.asked).toBe(true);
  });

  it("opens Settings on the noticing page on Open settings and hides the bubble", async () => {
    const yui = device();

    await yui.settle();
    expect(yui.bubble).toEqual(QUESTION);
    await yui.press("Open settings");
    expect(yui.opened).toEqual(["talk noticing"]);
    expect(yui.bubble).toEqual([...QUESTION, "(hidden)"]);
  });

  it("says she can turn it on later on No thanks", async () => {
    const yui = device();

    await yui.settle();
    await yui.press("No thanks");
    expect(yui.bubble).toEqual([...QUESTION, ANSWERED]);
    expect(yui.world.asked).toBe(true);
  });

  it("asks when the login question cannot show because the earlier hints were not seen", async () => {
    const yui = device({
      loginAskedBefore: false,
      loginState: "off",
      introducedBefore: false,
    });

    await yui.settle();
    expect(yui.bubble).toEqual(QUESTION);
    expect(yui.world.asked).toBe(true);
  });
});
