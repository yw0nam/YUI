// @vitest-environment jsdom
/** wire-next-block.test.ts — the buttons under her question at a break's end, on her real bubble. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { UtteranceIdentity } from "../../../contract";
import { createActiveHoursSettings } from "../../../settings/active-hours/active-hours-settings";
import { createBasePaceSettings } from "../../../settings/active-hours/base-pace-settings";
import type { BubbleDisplay } from "../../../settings/appearance/bubble-display-settings";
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
function afterBreak(display: BubbleDisplay = "recede") {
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
    bubbleDisplay: () => display,
    voiceAvailable: () => true,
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
  const voice = {
    onUtteranceStart: (cb: () => void) => {
      starts.add(cb);
      return () => starts.delete(cb);
    },
    onUtteranceEnd: (cb: (id: UtteranceIdentity, ended: "complete" | "interrupted") => void) => {
      ends.add(cb);
      return () => ends.delete(cb);
    },
  };
  disposers.push(
    surfaces.dispose,
    activeHours.dispose,
    wireNextBlock({
      bound: false,
      voice,
      surfaces,
      activeHours,
      restSettings,
      log: { info: () => {} },
    }),
  );
  restSettings.start("focus_25", { goal: "write the report" });
  vi.advanceTimersByTime(30 * 60_000);

  let turns = 0;
  const next = (event_name = "focus.break_ended"): UtteranceIdentity => ({
    turn_id: `t${++turns}`,
    event_name,
  });
  /** A line opens in the voice; her bubble may draw it late, or never. */
  const open = (identity = next()): UtteranceIdentity => {
    for (const cb of starts) cb();
    return identity;
  };
  /** The bubble shows the line's whole text while its voice plays. */
  const draw = (identity: UtteranceIdentity, opened = (): void => {}): void => {
    surfaces.beginSpeech(identity);
    opened();
    surfaces.pushSpeech("Shall we do another one?", identity);
    surfaces.endSpeech({ defer: true }, identity);
  };
  const begin = (event_name?: string): UtteranceIdentity => {
    const identity = next(event_name);
    draw(identity, () => open(identity));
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
    think: (state: Reasoning) => onReasoning(state),
    open,
    draw,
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

/** A line of the app's own takes the bubble, as an app notice does or, with `opts`, an Ask card's line. */
function interrupt(w: Window, opts?: { aside: true; parks: "new" }): void {
  w.surfaces.beginSpeech(undefined, opts);
  w.surfaces.pushSpeech("Look at this.");
  w.surfaces.endSpeech();
}

it.each<[string, BubbleDisplay, (w: Window) => void]>([
  ["was cut off", "recede", (w) => w.end(w.begin(), "interrupted")],
  ["answers another event", "recede", (w) => w.end(w.begin("signals.catchup"))],
  [
    "ends after her next line began",
    "recede",
    (w) => {
      const question = w.begin();
      w.begin("signals.catchup");
      w.end(question);
    },
  ],
  ...(["recede", "voice_only"] as const).flatMap(
    (display): [string, BubbleDisplay, (w: Window) => void][] => [
      [
        "ends after an app notice replaced it",
        display,
        (w) => {
          const question = w.begin();
          interrupt(w);
          w.end(question);
        },
      ],
      [
        "ends under an Ask card's line",
        display,
        (w) => {
          const question = w.begin();
          interrupt(w, { aside: true, parks: "new" });
          w.end(question);
        },
      ],
    ],
  ),
  [
    "ends on an empty bubble, its text having gone to another window",
    "recede",
    (w) => {
      w.surfaces.hideSpeech();
      w.end(w.open());
    },
  ],
  [
    "ends after a Focus started by another way",
    "recede",
    (w) => {
      const question = w.begin();
      w.restSettings.start("focus_50");
      w.end(question);
    },
  ],
])("a question on her bubble shows the buttons, and a line that %s shows none (%s)", (_name, display, play) => {
  const w = afterBreak(display);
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

it("her thinking again in the question's own turn leaves the buttons in place", () => {
  const w = afterBreak();
  w.ask();

  w.think({ text: "Anything else to say?", live: true });
  const thinking = w.labels();
  w.think({ text: "", live: false });

  expect([thinking, w.labels()]).toEqual([BUTTONS, BUTTONS]);
});

it("a question drawn only once an Ask card's line is over still gets its buttons in Voice only", () => {
  const w = afterBreak("voice_only");
  interrupt(w, { aside: true, parks: "new" });
  const question = w.open();

  w.draw(question);
  w.end(question);

  expect(w.labels()).toEqual(BUTTONS);
});

it("a Focus started by another way takes the buttons away", () => {
  const w = afterBreak();
  w.ask();
  const offered = w.labels();

  w.restSettings.start("focus_50");

  expect([offered, w.labels()]).toEqual([BUTTONS, []]);
});
