// @vitest-environment jsdom
/** The question about her voice at a Focus's start, on her real bubble. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SpeechAction } from "../../../io/bridge/message/message-remote";
import { mountWindow, setUpFakeTime, tearDownFakeTime } from "./test-helpers";
import { wireFocusVoiceQuestion } from "./wire-focus-voice-question";

const BUTTONS = ["Turn voice off", "Keep it on"];
const QUESTION = "Turn voice off during a Focus? Replies still show as text.";

beforeEach(setUpFakeTime);
afterEach(tearDownFakeTime);

/** Main's window wired with the voice question; `focusRuns` opens it in the middle of a Focus. */
function questionWindow({ focusRuns = false } = {}) {
  const world = { voice: true, free: true };
  const w = mountWindow({ voiceAvailable: () => world.voice });
  if (focusRuns) w.restSettings.start("focus_25");
  let becameFree = (): void => {};
  /** The question's answers as the message window holds them, where a press can arrive late. */
  let answers: readonly SpeechAction[] = [];
  w.register(
    wireFocusVoiceQuestion({
      bound: false,
      surfaces: {
        ...w.surfaces,
        showSpeechActions: (actions, opts) => {
          if (actions.length > 0) answers = actions;
          w.surfaces.showSpeechActions(actions, opts);
        },
      },
      activeHours: w.activeHours,
      restSettings: w.restSettings,
      voiceAvailable: () => world.voice,
      mayAsk: () => world.free,
      onMayAsk: (cb) => {
        becameFree = cb;
        return () => {
          becameFree = () => {};
        };
      },
      log: { info: () => {} },
    }),
  );
  return {
    ...w,
    world,
    pressLate: (label: string) => answers.find((a) => a.label === label)!.onClick(),
    free() {
      world.free = true;
      becameFree();
    },
    line: () => document.querySelector(".yui-bubble__text")?.textContent,
    isVoiceOff: () => w.restSettings.get()?.voiceOff === true,
  };
}

it("asks at every Focus's start, and Turn voice off holds her voice for that Focus only", () => {
  const w = questionWindow();

  w.restSettings.start("focus_25");
  const asked = [w.line(), w.labels(), w.isVoiceOff()];
  w.buttons()[0]?.click();
  const answered = [w.isVoiceOff(), w.isVisible()];
  vi.advanceTimersByTime(1000);
  w.restSettings.start("focus_50");
  const next = [w.line(), w.labels(), w.isVoiceOff()];

  expect([asked, answered, next]).toEqual([
    [QUESTION, BUTTONS, false],
    [true, false],
    [QUESTION, BUTTONS, false],
  ]);
});

it("waits for a running turn, then asks once", () => {
  const w = questionWindow();
  w.world.free = false;
  w.restSettings.start("focus_25");
  const during = w.labels();

  w.free();
  const after = w.labels();
  w.buttons()[1]?.click();
  w.free();

  expect([during, after, w.labels(), w.isVoiceOff()]).toEqual([[], BUTTONS, [], false]);
});

it("takes the buttons away after 60 s with no answer, and her voice stays on", () => {
  const w = questionWindow();
  w.restSettings.start("focus_25");
  vi.advanceTimersByTime(59_999);
  const before = w.labels();

  vi.advanceTimersByTime(1);

  expect([before, w.labels(), w.isVoiceOff()]).toEqual([BUTTONS, [], false]);
});

it("takes the question's buttons away when the Focus ends, and a late press leaves the next Focus and the bubble alone", () => {
  const w = questionWindow();
  w.restSettings.start("focus_25");
  const asked = w.labels();
  w.restSettings.end();
  const ended = w.labels();
  vi.advanceTimersByTime(1000);
  w.world.voice = false;
  w.restSettings.start("focus_50");
  w.surfaces.beginSpeech();
  w.surfaces.pushSpeech("Something is off.");
  w.surfaces.endSpeech();

  w.pressLate("Turn voice off");

  expect([asked, ended, w.isVoiceOff(), w.isVisible()]).toEqual([BUTTONS, [], false, true]);
});

it.each<
  [string, () => ReturnType<typeof questionWindow>, (w: ReturnType<typeof questionWindow>) => void]
>([
  [
    "her voice cannot speak",
    () => questionWindow(),
    (w) => {
      w.world.voice = false;
      w.restSettings.start("focus_25");
    },
  ],
  [
    "the window opens in the middle of a Focus",
    () => questionWindow({ focusRuns: true }),
    (w) => {
      w.free();
      vi.advanceTimersByTime(60_000);
    },
  ],
  ["a Rest starts", () => questionWindow(), (w) => w.restSettings.start("hour")],
])("asks nothing when %s", (_name, open, play) => {
  const w = open();

  play(w);

  expect(w.labels()).toEqual([]);
});
