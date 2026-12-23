/** wire-login-question.test.ts — the one-time start at login question over fake surfaces that record what the bubble shows. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpeechAction } from "../../../io/bridge/message/message-remote";
import type { Os } from "../../../tauri-env";
import { setLocale } from "../../../ui/i18n";
import type { LoginItemState } from "../io/login-item";
import { loginQuestionIntroduced, wireLoginQuestion } from "./wire-login-question";

const QUESTION = ["Start YUI when you log in?", "[Yes] [No thanks]"];

const wired: { dispose(): void }[] = [];

beforeEach(() => {
  setLocale("en");
  vi.useFakeTimers();
});

afterEach(() => {
  for (const question of wired.splice(0)) question.dispose();
  vi.useRealTimers();
});

/** A device where nobody was asked, the system reports `off`, and the fields say whether the controls hint came before this start. */
function device(os: Os = "macos", introducedBefore = true) {
  /** What the bubble showed, in order: each line, its buttons, and a hide by the question. */
  const bubble: string[] = [];
  const sets: boolean[] = [];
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
  const state = { asked: false, free: true, chatOnBubble: true };
  const system = {
    read: async (): Promise<LoginItemState> => "off",
    set: async (): Promise<LoginItemState> => "on",
  };
  let current: { dispose(): void; mayShow?(): Promise<boolean> } | undefined;
  const start = (): void => {
    current = wireLoginQuestion({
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
        loginItem: {
          read: () => system.read(),
          set: (on) => {
            sets.push(on);
            return system.set();
          },
        },
        os,
        introducedBefore,
        asked: () => state.asked,
        markAsked: () => {
          state.asked = true;
        },
        isFree: () => state.free,
        isChatOnBubble: () => state.chatOnBubble,
        openSettings: (page) => opened.push(page),
      } as never);
    wired.push(current);
  };
  start();
  return {
    bubble,
    sets,
    opened,
    state,
    system,
    restart: start,
    mayShow: () => current?.mayShow?.(),
    dispose: () => wired.at(-1)?.dispose(),
    bubbleShows: () => report(true),
    /** Hovering the pill or opening the Backlog brings the bubble back with no report. */
    bubbleReopens: () => {
      onScreen = true;
    },
    bubbleLeaves: () => report(false),
    wait: (ms: number) => vi.advanceTimersByTimeAsync(ms),
    /** A line of hers leaves the bubble and the wait after it runs out. */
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

describe("wireLoginQuestion", () => {
  it("asks 1000 ms after her bubble left, and never again on this device", async () => {
    const yui = device();

    yui.bubbleLeaves();
    await yui.wait(999);
    expect(yui.bubble).toEqual([]);
    await yui.wait(1);
    expect(yui.bubble).toEqual(QUESTION);
    expect(yui.state.asked).toBe(true);

    await yui.settle();
    yui.restart();
    await yui.settle();
    expect(yui.bubble).toEqual(QUESTION);
  });

  it.each<[Os, string[]]>([
    ["macos", [...QUESTION, "YUI will start when you log in. Change it in Settings › General."]],
    [
      "windows",
      [
        "Start YUI when you sign in?",
        "[Yes] [No thanks]",
        "YUI will start when you sign in. Change it in Settings › General.",
      ],
    ],
  ])("turns it on after a yes and says where the setting lives, on %s", async (os, shown) => {
    const yui = device(os);

    await yui.settle();
    await yui.press("Yes");
    expect(yui.bubble).toEqual(shown);
    expect(yui.sets).toEqual([true]);
  });

  it.each<[string, () => Promise<LoginItemState>]>([
    ["reports it blocked", async () => "blocked"],
    ["rejects it", () => Promise.reject(new Error("refused"))],
  ])("says YUI could not be added when the system %s, with a button to Settings", async (_name, set) => {
    const yui = device();
    yui.system.set = set;

    await yui.settle();
    await yui.press("Yes");
    expect(yui.bubble).toEqual([
      ...QUESTION,
      "YUI could not be added to the login items.",
      "[Open Settings]",
    ]);

    await yui.press("Open Settings");
    expect(yui.opened).toEqual(["general"]);
    expect(yui.bubble.at(-1)).toBe("(hidden)");
  });

  it("hides after a no and changes nothing", async () => {
    const yui = device();

    await yui.settle();
    await yui.press("No thanks");
    expect(yui.bubble).toEqual([...QUESTION, "(hidden)"]);
    expect(yui.sets).toEqual([]);
  });

  it("ignores a second press while the answer is pending", async () => {
    const yui = device();
    let answer = (_state: LoginItemState): void => {};
    yui.system.set = () =>
      new Promise((resolve) => {
        answer = resolve;
      });

    await yui.settle();
    await yui.press("Yes");
    await yui.press("Yes");
    await yui.press("No thanks");
    expect(yui.sets).toEqual([true]);
    expect(yui.bubble).toEqual(QUESTION);

    answer("on");
    await yui.wait(0);
    expect(yui.bubble).toEqual([
      ...QUESTION,
      "YUI will start when you log in. Change it in Settings › General.",
    ]);
  });

  it("hides the question when she is busy as the answer arrives, and says only a refusal later", async () => {
    for (const [state, later] of [
      ["on", []],
      ["blocked", ["YUI could not be added to the login items.", "[Open Settings]"]],
    ] as const) {
      const yui = device();
      yui.system.set = async () => {
        yui.state.free = false;
        return state;
      };

      await yui.settle();
      await yui.press("Yes");
      expect(yui.bubble).toEqual([...QUESTION, "(hidden)"]);

      yui.state.free = true;
      await yui.wait(1000);
      expect(yui.bubble).toEqual([...QUESTION, "(hidden)", ...later]);
    }
  });

  it("skips the confirmation while a line she finished is still on the bubble", async () => {
    const yui = device();
    yui.system.set = async () => {
      yui.bubbleShows();
      return "on";
    };

    await yui.settle();
    await yui.press("Yes");
    await yui.settle();
    expect(yui.bubble).toEqual(QUESTION);
  });

  it("keeps a refusal that arrives while she speaks until 1000 ms after her line left", async () => {
    const yui = device();
    yui.system.set = async () => {
      yui.bubbleShows();
      yui.state.free = false;
      return "blocked";
    };

    await yui.settle();
    await yui.press("Yes");
    yui.state.free = true;
    await yui.wait(10_000);
    expect(yui.bubble).toEqual(QUESTION);

    yui.bubbleLeaves();
    await yui.wait(999);
    expect(yui.bubble).toEqual(QUESTION);
    await yui.wait(1);
    const shown = [...QUESTION, "YUI could not be added to the login items.", "[Open Settings]"];
    expect(yui.bubble).toEqual(shown);

    await yui.settle();
    expect(yui.bubble).toEqual(shown);
  });

  it.each<[string, (yui: ReturnType<typeof device>) => () => void]>([
    [
      "she is busy when the wait ends",
      ({ state }) => {
        state.free = false;
        return () => {
          state.free = true;
        };
      },
    ],
    [
      "her chat shows in another window",
      ({ state }) => {
        state.chatOnBubble = false;
        return () => {
          state.chatOnBubble = true;
        };
      },
    ],
    ...(["on", "blocked", "unsupported", "unavailable"] as const).map(
      (reported): [string, (yui: ReturnType<typeof device>) => () => void] => [
        `the system reports ${reported}`,
        ({ system }) => {
          system.read = async () => reported;
          return () => {
            system.read = async () => "off";
          };
        },
      ],
    ),
  ])("does not ask while %s, and asks after a later hide", async (_name, hold) => {
    const yui = device();
    const release = hold(yui);

    await yui.settle();
    await yui.wait(10_000);
    expect(yui.bubble).toEqual([]);
    expect(yui.state.asked).toBe(false);

    release();
    await yui.settle();
    expect(yui.bubble).toEqual(QUESTION);
  });

  it("asks only after both the controls hint and the pointer line came before this start", () => {
    expect(loginQuestionIntroduced(true, false)).toBe(false);
    expect(loginQuestionIntroduced(false, true)).toBe(false);
    expect(loginQuestionIntroduced(true, true)).toBe(true);
  });

  it("asks only when the hint and the pointer line were seen before this start", async () => {
    const fresh = device("macos", false);
    await fresh.settle();
    expect(fresh.bubble).toEqual([]);
    expect(fresh.state.asked).toBe(false);

    const introduced = device("macos", true);
    await introduced.settle();
    expect(introduced.bubble).toEqual(QUESTION);
    expect(introduced.state.asked).toBe(true);
  });

  it("starts the wait over when the bubble shows again inside it", async () => {
    const yui = device();

    yui.bubbleLeaves();
    await yui.wait(500);
    yui.bubbleShows();
    yui.bubbleLeaves();
    await yui.wait(999);
    expect(yui.bubble).toEqual([]);
    await yui.wait(1);
    expect(yui.bubble).toEqual(QUESTION);
  });

  it("starts no wait on a hide with nothing on the bubble", async () => {
    const yui = device();
    yui.state.free = false;
    await yui.settle();
    yui.state.free = true;

    yui.bubbleLeaves();
    await yui.wait(10_000);
    expect(yui.bubble).toEqual([]);

    await yui.settle();
    expect(yui.bubble).toEqual(QUESTION);
  });

  it("does not ask over a bubble reopened inside the wait, and asks once that leaves", async () => {
    const yui = device();

    yui.bubbleLeaves();
    await yui.wait(500);
    yui.bubbleReopens();
    await yui.wait(10_000);
    expect(yui.bubble).toEqual([]);

    yui.bubbleLeaves();
    await yui.wait(1000);
    expect(yui.bubble).toEqual(QUESTION);
  });

  it.each([
    "bubbleShows",
    "bubbleReopens",
  ] as const)("does not ask when the system is read and meanwhile %s", async (happens) => {
    const yui = device();
    yui.system.read = async () => {
      yui[happens]();
      return "off";
    };

    await yui.settle();
    expect(yui.bubble).toEqual([]);

    yui.system.read = async () => "off";
    await yui.settle();
    expect(yui.bubble).toEqual(QUESTION);
  });

  it("asks once when two reads end together", async () => {
    const yui = device();
    const answers: ((state: LoginItemState) => void)[] = [];
    yui.system.read = () => new Promise((resolve) => answers.push(resolve));

    await yui.settle();
    await yui.settle();
    for (const answer of answers) answer("off");
    await yui.wait(0);
    expect(yui.bubble).toEqual(QUESTION);
  });

  it("shows nothing when it is disposed during a read", async () => {
    const yui = device();
    let answer = (_state: LoginItemState): void => {};
    yui.system.read = () =>
      new Promise((resolve) => {
        answer = resolve;
      });

    await yui.settle();
    yui.dispose();
    answer("off");
    await yui.wait(0);
    expect(yui.bubble).toEqual([]);
  });

  it("owns whether the login question may still show", async () => {
    const fresh = device("macos", false);
    expect(typeof fresh.mayShow).toBe("function");
    expect(await fresh.mayShow!()).toBe(false);

    const off = device("macos", true);
    expect(await off.mayShow!()).toBe(true);

    off.state.asked = true;
    expect(await off.mayShow!()).toBe(false);
  });
});
