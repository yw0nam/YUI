// @vitest-environment jsdom
/** wire-next-block.test.ts — the buttons under her question at a break's end, on her real bubble. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { UtteranceIdentity } from "../../../contract";
import { createActiveHoursSettings } from "../../../settings/active-hours/active-hours-settings";
import { createBasePaceSettings } from "../../../settings/active-hours/base-pace-settings";
import { createAgentSettings } from "../../../settings/backend/agent-settings";
import type { PersistedStorage } from "../../../settings/persisted-store";
import { createRestSettings } from "../../../settings/rest/rest-settings";
import { createProactiveGapStore } from "../../../settings/settings-stores";
import { setLocale } from "../../../ui/i18n";
import { createSurfaces } from "../../../ui/surfaces/surfaces";
import { noTool } from "../../../ui/surfaces/test-helpers";
import { createWindowActiveHours } from "../dispatcher/window-active-hours";
import { wireNextBlock } from "./wire-next-block";

const BUTTONS = ["Another 25 min", "Not now"];
const DWELL_MS = 5000;

const memoryStorage = <T>(): PersistedStorage<T> => {
  let saved: T | null = null;
  return {
    load: () => saved,
    save: (s) => {
      saved = s;
    },
  };
};

const disposers: (() => void)[] = [];

beforeEach(() => {
  setLocale("en");
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 19, 10, 0));
  // Under reduced motion a line shows whole, so its end is not held back by the typing.
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});

afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Main's window right after the break of a finished Focus 25 ran out. */
function afterBreak() {
  type Reasoning = { text: string; live: boolean };
  let onReasoning: (state: Reasoning) => void = () => {};
  const surfaces = createSurfaces({
    reasoning: {
      get: () => ({ text: "", live: false }),
      subscribe: (cb) => {
        onReasoning = cb;
        return () => {};
      },
    },
    tool: noTool,
    mount: document.body,
    dwellMs: DWELL_MS,
    compact: true,
  });
  const restSettings = createRestSettings({ storage: memoryStorage() });
  const activeHours = createWindowActiveHours({
    activeHoursSettings: createActiveHoursSettings({ storage: memoryStorage() }),
    basePaceSettings: createBasePaceSettings({ storage: memoryStorage() }),
    agentSettings: createAgentSettings({ storage: memoryStorage() }),
    proactiveGapSettings: createProactiveGapStore(memoryStorage()),
    restSettings,
  });
  const starts = new Set<() => void>();
  const ends = new Set<(id: UtteranceIdentity, ended: "complete" | "interrupted") => void>();
  const chat = { onBubble: true };
  disposers.push(
    surfaces.dispose,
    activeHours.dispose,
    wireNextBlock({
      voice: {
        onUtteranceStart: (cb) => {
          starts.add(cb);
          return () => starts.delete(cb);
        },
        onUtteranceEnd: (cb) => {
          ends.add(cb);
          return () => ends.delete(cb);
        },
      },
      surfaces,
      activeHours,
      restSettings,
      isChatOnBubble: () => chat.onBubble,
      log: { info: () => {} },
    }),
  );
  restSettings.start("focus_25", { goal: "write the report" });
  vi.advanceTimersByTime(30 * 60_000);

  /** One of her lines: its text is in and its voice still plays. */
  const begin = (event_name = "focus.break_ended"): UtteranceIdentity => {
    const identity = { turn_id: "t1", event_name };
    surfaces.beginSpeech(identity);
    for (const cb of starts) cb();
    surfaces.pushSpeech("Shall we do another one?", identity);
    surfaces.endSpeech({ defer: true }, identity);
    return identity;
  };
  const end = (identity: UtteranceIdentity, ended: "complete" | "interrupted" = "complete") => {
    surfaces.finishSpeech({ played: true, failed: false });
    for (const cb of ends) cb(identity, ended);
  };
  const buttons = () => [
    ...document.querySelectorAll<HTMLButtonElement>(".yui-bubble__speech-action button"),
  ];
  return {
    surfaces,
    restSettings,
    chat,
    think: (state: Reasoning) => onReasoning(state),
    begin,
    end,
    ask: () => end(begin()),
    labels: () => buttons().map((b) => b.textContent),
    press: (label: string) =>
      buttons()
        .find((b) => b.textContent === label)!
        .click(),
    isVisible: () => document.querySelector(".yui-bubble")!.classList.contains("is-visible"),
  };
}

it("Another 25 min starts the same Focus with the same goal and takes the buttons away", () => {
  const w = afterBreak();
  w.ask();
  const offered = w.labels();

  if (offered.length > 0) w.press("Another 25 min");

  const running = w.restSettings.get();
  expect([offered, running?.choice, running?.goal, w.labels()]).toEqual([
    BUTTONS,
    "focus_25",
    "write the report",
    [],
  ]);
});

it("Not now hides the bubble and starts nothing", () => {
  const w = afterBreak();
  w.ask();
  const offered = w.labels();

  if (offered.length > 0) w.press("Not now");

  expect([offered, w.isVisible(), w.restSettings.get()]).toEqual([BUTTONS, false, null]);
});

type Window = ReturnType<typeof afterBreak>;

it.each<[string, (w: Window) => void]>([
  ["was cut off", (w) => w.end(w.begin(), "interrupted")],
  ["answers another event", (w) => w.end(w.begin("signals.catchup"))],
  [
    "ends after her next line began",
    (w) => {
      const question = w.begin();
      w.begin("signals.catchup");
      w.end(question);
    },
  ],
  [
    "ends after an app notice replaced it",
    (w) => {
      const question = w.begin();
      w.surfaces.beginSpeech();
      w.surfaces.pushSpeech("Something is off.");
      w.surfaces.endSpeech();
      w.end(question);
    },
  ],
  [
    "is not on her own bubble",
    (w) => {
      w.chat.onBubble = false;
      w.ask();
    },
  ],
  [
    "ends after a Focus started by another way",
    (w) => {
      const question = w.begin();
      w.restSettings.start("focus_50");
      w.end(question);
    },
  ],
])("a question on her bubble shows the buttons, and a line that %s shows none", (_name, play) => {
  const w = afterBreak();
  w.ask();
  const offered = w.labels();

  play(w);

  expect([offered, w.labels()]).toEqual([BUTTONS, []]);
});

it("the buttons leave after 60 s, and the bubble takes its dwell", () => {
  const w = afterBreak();
  w.ask();
  vi.advanceTimersByTime(59_999);
  const before = [w.labels(), w.isVisible()];
  vi.advanceTimersByTime(1);
  const after = [w.labels(), w.isVisible()];
  vi.advanceTimersByTime(DWELL_MS + 5000);

  expect([before, after, w.isVisible()]).toEqual([[BUTTONS, true], [[], true], false]);
});

it("a notice that replaces the question keeps its own button past the 60 s", () => {
  const w = afterBreak();
  w.ask();
  const offered = w.labels();
  vi.advanceTimersByTime(30_000);
  w.surfaces.beginSpeech();
  w.surfaces.pushSpeech("Something is off.");
  w.surfaces.endSpeech();
  w.surfaces.showSpeechActions([{ label: "Fix it", onClick: () => {} }]);

  vi.advanceTimersByTime(60_000);

  expect([offered, w.labels()]).toEqual([BUTTONS, ["Fix it"]]);
});

it("a later turn that only thinks takes the buttons away, and the bubble leaves after it", () => {
  const w = afterBreak();
  w.ask();
  const offered = w.labels();

  w.think({ text: "Is this worth saying?", live: true });
  const thinking = w.labels();
  w.think({ text: "", live: false });
  vi.advanceTimersByTime(DWELL_MS + 5000);

  expect([offered, thinking, w.isVisible()]).toEqual([BUTTONS, [], false]);
});

it("a Focus started by another way takes the buttons away", () => {
  const w = afterBreak();
  w.ask();
  const offered = w.labels();

  w.restSettings.start("focus_50");

  expect([offered, w.labels()]).toEqual([BUTTONS, []]);
});
