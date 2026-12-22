/** wire-things-pointer.test.ts — the one-time pointer line over fake surfaces that record what the bubble shows. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpeechAction } from "../../../io/bridge/message/message-remote";
import { setLocale } from "../../../ui/i18n";
import { wireThingsPointer } from "./wire-things-pointer";

const POINTER = [
  "Press Ctrl\\+Shift\\+Y and open Things to do beside the input box.",
  "[Open] [Later]",
];

const wired: { dispose(): void }[] = [];

beforeEach(() => {
  setLocale("en");
  vi.useFakeTimers();
});

afterEach(() => {
  for (const pointer of wired.splice(0)) pointer.dispose();
  vi.useRealTimers();
});

/** A device where the controls hint was seen, the pointer was not, a backend is set and her chat is on her bubble. */
function device(opts: { hotkey?: string; isMac?: boolean } = {}) {
  /** What the bubble showed, in order: each line and its buttons, a hide and the actions' call order. */
  const bubble: string[] = [];
  const order: string[] = [];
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
  const state = {
    hintSeen: true,
    seen: false,
    chatConfigured: true,
    free: true,
    chatOnBubble: true,
  };
  const start = (): void => {
    wired.push(
      wireThingsPointer({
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
            order.push("hideSpeech");
            report(false);
          },
          summonInput() {
            order.push("summonInput");
          },
        },
        hotkey: opts.hotkey ?? "CmdOrCtrl+Shift+Y",
        isMac: opts.isMac ?? false,
        hintSeen: () => state.hintSeen,
        seen: () => state.seen,
        markSeen: () => {
          state.seen = true;
        },
        chatConfigured: () => state.chatConfigured,
        isFree: () => state.free,
        isChatOnBubble: () => state.chatOnBubble,
        openList: () => {
          order.push("openList");
        },
      }),
    );
  };
  start();
  return {
    bubble,
    order,
    state,
    restart: start,
    bubbleLeaves: () => report(false),
    wait: (ms: number) => vi.advanceTimersByTimeAsync(ms),
    /** A line leaves the bubble and the wait after it runs out. */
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

describe("wireThingsPointer", () => {
  it("shows the pointer 1000 ms after her bubble left, marks it seen, and never shows again", async () => {
    const yui = device();

    yui.bubbleLeaves();
    await yui.wait(999);
    expect(yui.bubble).toEqual([]);
    await yui.wait(1);
    expect(yui.bubble).toEqual(POINTER);
    expect(yui.state.seen).toBe(true);

    await yui.settle();
    yui.restart();
    await yui.settle();
    expect(yui.bubble).toEqual(POINTER);
  });

  it("waits while a turn runs, and shows after a later hide", async () => {
    const yui = device();
    yui.state.free = false;

    await yui.settle();
    await yui.wait(10_000);
    expect(yui.bubble).toEqual([]);
    expect(yui.state.seen).toBe(false);

    yui.state.free = true;
    await yui.settle();
    expect(yui.bubble).toEqual(POINTER);
  });

  it.each<[string, (yui: ReturnType<typeof device>) => () => void]>([
    [
      "the controls hint was not seen",
      ({ state }) => {
        state.hintSeen = false;
        return () => {
          state.hintSeen = true;
        };
      },
    ],
    [
      "no chat backend is set",
      ({ state }) => {
        state.chatConfigured = false;
        return () => {
          state.chatConfigured = true;
        };
      },
    ],
    [
      "her chat shows on another surface",
      ({ state }) => {
        state.chatOnBubble = false;
        return () => {
          state.chatOnBubble = true;
        };
      },
    ],
  ])("does not show while %s, and shows after a later hide", async (_name, hold) => {
    const yui = device();
    const release = hold(yui);

    await yui.settle();
    await yui.wait(10_000);
    expect(yui.bubble).toEqual([]);
    expect(yui.state.seen).toBe(false);

    release();
    await yui.settle();
    expect(yui.bubble).toEqual(POINTER);
  });

  it.each<[string, string[]]>([
    ["CmdOrCtrl+Shift+Y", POINTER],
    [
      "   ",
      ["Open Things to do beside the input box to try something together.", "[Open] [Later]"],
    ],
  ])("shows the pointer for hotkey %j", async (hotkey, shown) => {
    const yui = device({ hotkey });

    await yui.settle();
    expect(yui.bubble).toEqual(shown);
  });

  it.each<[string, string[]]>([
    ["Open", ["hideSpeech", "summonInput", "openList"]],
    ["Later", ["hideSpeech"]],
  ])("%s runs its actions in order and hides the pointer", async (label, expected) => {
    const yui = device();
    await yui.settle();

    await yui.press(label);

    expect(yui.order).toEqual(expected);
    expect(yui.bubble.at(-1)).toBe("(hidden)");
  });
});
