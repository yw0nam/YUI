/** ask-performance.test.ts — her side of a card that takes an answer, once none did: the filler pauses, she points to her Ask window, it opens, she says an ask line; she lets go once no card takes an answer. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createDragState, type DragState } from "../../../ambient/locomotion/drag/drag-state";
import type { FillerTier } from "../../../config/validators/filler";
import type { Posture } from "../../../contract";
import type { DropSettle } from "../../../dispatcher/sources/gesture/window-drop/window-drop-source";
import type { PluginRequestFrame } from "../../../io/chat/tools/run/plugin-request-frame";
import {
  type AskWindowFrame,
  askFrameKey,
  type SettingsRequestFrame,
} from "../../../io/chat/tools/run/settings-request-frame";
import type { AskFrame } from "../../../io/chat/websocket/websocket-frames";
import type { SpeechBreakOff } from "../../../io/voice/tts/speech-playback";
import type { AskFrames } from "../io/bridge/ask-bridge";
import {
  type AskPerformance,
  type AskPerformanceDeps,
  createAskPerformance,
} from "./ask-performance";

const SETTINGS: SettingsRequestFrame = {
  type: "settings_request",
  request_id: "s1",
  name: "Rin",
  changes: [],
};
const ASK: AskFrame = {
  type: "ask",
  ask: {
    ask_id: "a1",
    questions: [{ id: "q1", prompt: "Which folder?", choices: [], text: true }],
  },
};
const PLUGIN_BUSY: PluginRequestFrame = {
  type: "plugin_request",
  request_id: "p1",
  name: "Rin",
  kind: "add",
  plugin: {
    id: "calendar-read",
    description: "",
    servers: [],
    files: [],
    env: [],
    secrets: [],
    skills: [],
  },
  expected_generation: null,
  phase: "busy",
};
const PLUGIN: PluginRequestFrame = { ...PLUGIN_BUSY, phase: undefined };
const ASK_MULTI: AskFrame = {
  type: "ask",
  ask: {
    ask_id: "m1",
    title: "Which setup?",
    questions: [
      { id: "q1", prompt: "First?", choices: [], text: true },
      { id: "q2", prompt: "Second?", choices: [], text: true },
    ],
  },
};
const ASK_MULTI_NO_TITLE: AskFrame = {
  type: "ask",
  ask: {
    ask_id: "m2",
    questions: [
      { id: "q1", prompt: "First?", choices: [], text: true },
      { id: "q2", prompt: "Second?", choices: [], text: true },
    ],
  },
};
const LOCAL: AskWindowFrame = {
  type: "local_access_request",
  request_id: "la1",
  name: "Rin",
  kind: "folder_read",
  folder_path: "/tmp",
  target_path: "/tmp/notes",
};

function setup(
  side: "left" | "right",
  {
    unsettled = false,
    perched = false,
    peeking = false,
    posture = "standing",
    strolling = false,
    busy = false,
    deferredSide = false,
    speechOwed = false,
    openUtterance = false,
    manualConfirm = false,
    drag,
  }: {
    unsettled?: boolean;
    perched?: boolean;
    peeking?: boolean;
    posture?: Posture["state"];
    strolling?: boolean;
    busy?: boolean;
    deferredSide?: boolean;
    speechOwed?: boolean;
    openUtterance?: boolean;
    manualConfirm?: boolean;
    drag?: DragState;
  } = {},
) {
  const ops: string[] = [];
  const sends: AskFrames[] = [];
  const settles = new Set<(outcome: DropSettle) => void>();
  const state = { open: false, unsettled, side: "right" as "left" | "right" };
  const shownListeners = new Set<(shown: boolean) => void>();
  /** Each break-off she asked for, in order, as her deps record it. */
  const breaks: Array<{
    say: string[];
    tiers: Array<FillerTier | undefined>;
    release: Array<string | undefined>;
    held(result: "held" | "cut"): void;
    cut(): void;
  }> = [];
  const saidTiers: Array<FillerTier | undefined> = [];
  let free = !busy;
  let owed = speechOwed;
  let releaseSide: (() => void) | null = null;
  let performance!: AskPerformance;
  const breakOff = (): SpeechBreakOff => {
    let settleHeld!: (result: "held" | "cut") => void;
    let settleCut!: () => void;
    const record = {
      say: [] as string[],
      tiers: [] as Array<FillerTier | undefined>,
      release: [] as Array<string | undefined>,
      held: (result: "held" | "cut") => {
        settleHeld(result);
        if (result === "cut") settleCut();
      },
      cut: () => settleCut(),
    };
    breaks.push(record);
    return {
      held: new Promise<"held" | "cut">((resolve) => {
        settleHeld = resolve;
      }),
      cut: new Promise<void>((resolve) => {
        settleCut = resolve;
      }),
      say: (line, tier) => {
        record.say.push(line);
        record.tiers.push(tier);
        return Promise.resolve("spoken" as const);
      },
      // Records the resume line Ask offers; whether it is said is the playback's call.
      release: (line) => record.release.push(line()),
    };
  };
  const deps: AskPerformanceDeps = {
    window: {
      prepare: () => {
        state.open = true;
        ops.push("prepare");
      },
      send: (frames) => {
        state.open = true;
        ops.push(`send ${frames.frames.length} for ${frames.name}`);
        sends.push(frames);
        if (!manualConfirm)
          performance.cardShown?.(
            frames.focusKey ?? askFrameKey(frames.frames[0]!),
            frames.revision!,
          );
      },
      close: () => {
        state.open = false;
        ops.push("close");
      },
      isOpen: () => state.open,
      side: () => state.side,
      resolveSide: deferredSide
        ? () =>
            new Promise<"left" | "right">((resolve) => {
              releaseSide = () => {
                state.side = side;
                resolve(side);
              };
            })
        : async () => {
            state.side = side;
            return side;
          },
      onShown: (cb) => {
        shownListeners.add(cb);
        return () => shownListeners.delete(cb);
      },
    },
    name: () => "Rin",
    renderer: {
      playMotion: (motion) => {
        ops.push(`motion ${JSON.stringify(motion)}`);
        return null;
      },
      releaseKeptMotion: () => ops.push("let go of the kept motion"),
    },
    cancelStroll: () => ops.push("end the stroll"),
    filler: {
      pause: () => ops.push("filler pause"),
      resume: () => ops.push("filler resume"),
    },
    resumeThinking: () => ops.push("resume thinking"),
    speech: {
      speakAside: (text, tier) => {
        saidTiers.push(tier);
        ops.push(`say ${text}`);
      },
      breakOff,
    },
    lines: () => ({
      ask_allow: ["Can you allow this?"],
      ask_choose: ["Which one?"],
      ask_allow_interject: ["Back to this one?"],
      ask_choose_interject: ["Which one first?"],
      resume: ["Where was I? Ah."],
    }),
    leanTail: (to) => ops.push(`tail ${to}`),
    // A real drag state when given; else a fake one the case settles itself.
    isDropUnsettled: drag ? drag.isUnsettled : () => state.unsettled,
    onDropSettled: drag
      ? drag.onSettled
      : (cb) => {
          settles.add(cb);
          return () => settles.delete(cb);
        },
    isStanding: () => posture === "standing" && !perched && !peeking,
    isStrolling: () => strolling,
    isInTurnBodyFree: () => free,
    isInTurnReactionFree: () => free && !owed,
    hasOutstandingSpeech: () => owed,
    hasOpenUtterance: () => openUtterance,
  };
  const settle = (outcome: DropSettle) => {
    state.unsettled = false;
    for (const cb of [...settles]) cb(outcome);
  };
  performance = createAskPerformance(deps);
  /** The window reports it shows its cards (true) or no longer does (false). */
  const shown = (on: boolean) => {
    for (const cb of [...shownListeners]) cb(on);
  };
  const failOpen = () => {
    state.open = false;
    shown(false);
  };
  return {
    ops,
    breaks,
    saidTiers,
    sends,
    settle,
    shown,
    failOpen,
    /** Her speech reaches the next sentence boundary (held) or is cut. */
    hold: (result: "held" | "cut") => breaks.at(-1)?.held(result),
    setBusy: (next: boolean) => {
      free = !next;
    },
    setSpeechOwed: (next: boolean) => {
      owed = next;
    },
    setOpenUtterance: (next: boolean) => {
      openUtterance = next;
    },
    resolveSide: () => releaseSide?.(),
    performance,
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const guide = (mirror: boolean) => `motion {"id":"guide","keep":true,"mirror":${mirror}}`;
const GUIDE = guide(false);
const GUIDE_MIRRORED = guide(true);

/** The ops, in any order. */
const unordered = (ops: string[]) => [...ops].sort();
/** The members of `run` among the ops, in the order they happened. */
const inOrder = (ops: string[], run: string[]) => ops.filter((op) => run.includes(op));

it.each([
  ["right", "standing", {}, ["end the stroll", GUIDE_MIRRORED]],
  ["left", "standing", {}, ["end the stroll", GUIDE]],
  [
    "right",
    "strolling",
    { posture: "walking", strolling: true },
    ["end the stroll", GUIDE_MIRRORED],
  ],
] as const)("with the window on her %s while %s, ends a stroll, points toward the window, creates it, sends cards at 1 100 ms, and speaks after it shows", async (side, _, at, point) => {
  const { ops, shown, performance } = setup(side, at);
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(0);
  const atPoint = [...ops];
  await vi.advanceTimersByTimeAsync(1099);
  const beforeSend = [...ops];
  await vi.advanceTimersByTimeAsync(1);
  const atSend = ops.slice(beforeSend.length);
  shown(true);

  expect({
    atPoint: unordered(atPoint),
    beforeSend: unordered(beforeSend),
    atSend,
    afterShow: unordered(ops.slice(beforeSend.length + atSend.length)),
  }).toEqual({
    atPoint: unordered(["filler pause", ...point, "prepare"]),
    beforeSend: unordered(["filler pause", ...point, "prepare"]),
    atSend: ["send 1 for Rin"],
    afterShow: unordered([`tail ${side}`, "say Can you allow this?"]),
  });
  expect(inOrder(atPoint, [...point])).toEqual(point);
  performance.dispose();
});

it("points at an Ask card as at a request, then says its choose line once the window shows", async () => {
  const { ops, saidTiers, shown, performance } = setup("right");
  performance.cardsChanged([ASK]);
  await vi.advanceTimersByTimeAsync(0);
  const atPoint = [...ops];
  await vi.advanceTimersByTimeAsync(1100);
  const atSend = ops.slice(atPoint.length);
  shown(true);

  expect([
    unordered(atPoint),
    atSend,
    unordered(ops.slice(atPoint.length + atSend.length)),
  ]).toEqual([
    unordered(["filler pause", "end the stroll", GUIDE_MIRRORED, "prepare"]),
    ["send 1 for Rin"],
    unordered(["tail right", "say Which folder?"]),
  ]);
  expect(inOrder(atPoint, ["end the stroll", GUIDE_MIRRORED])).toEqual([
    "end the stroll",
    GUIDE_MIRRORED,
  ]);
  expect(saidTiers).toEqual([undefined]);
  performance.dispose();
});

it.each([
  ["a request while she sits on a window", SETTINGS, { perched: true }, "Can you allow this?"],
  ["a request while she peeks", SETTINGS, { peeking: true }, "Can you allow this?"],
  ["a request while she climbs", SETTINGS, { posture: "climbing" }, "Can you allow this?"],
  ["a request during a directed walk", SETTINGS, { posture: "walking" }, "Can you allow this?"],
] as const)("opens the window at once with no gesture for %s, says its line, and lets go once the cards empty", async (_, card, at, line) => {
  const { ops, shown, performance } = setup("right", at);
  performance.cardsChanged([card]);
  await vi.advanceTimersByTimeAsync(0);
  const beforeShow = [...ops];
  shown(true);
  const beforeEnd = ops.length;
  performance.cardsChanged([]);

  expect([
    unordered(beforeShow),
    unordered(ops.slice(beforeShow.length, beforeEnd)),
    unordered(ops.slice(beforeEnd)),
  ]).toEqual([
    unordered(["filler pause", "send 1 for Rin"]),
    unordered(["tail right", `say ${line}`]),
    unordered(["filler resume", "close"]),
  ]);
  performance.dispose();
});

it("starts again when an answerable card joins an open window that held none, sending it at once", async () => {
  const { ops, shown, sends, performance } = setup("left");
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(1100);
  shown(true);
  performance.cardsChanged([PLUGIN_BUSY]);
  const again = ops.length;
  performance.cardsChanged([PLUGIN_BUSY, { ...SETTINGS, request_id: "s2" }]);
  await vi.advanceTimersByTimeAsync(0);
  const started = ops.slice(again);

  expect(unordered(started)).toEqual(
    unordered([
      "filler pause",
      "end the stroll",
      GUIDE,
      "send 2 for Rin",
      "send 2 for Rin",
      "say Can you allow this?",
    ]),
  );
  expect(inOrder(started, ["end the stroll", GUIDE])).toEqual(["end the stroll", GUIDE]);
  expect(sends.at(-1)?.focusKey).toBe("settings_request:s2");
  performance.dispose();
});

// The reads before the drop settles are stale, so each row reads the opposite of where she settles.
it.each([
  ["on the floor", "floor", { perched: true }, ["end the stroll", GUIDE_MIRRORED, "prepare"]],
  ["on a window's top", "sat", {}, ["send 1 for Rin"]],
  ["peeking", "peeked", {}, ["send 1 for Rin"]],
] as const)("waits for a drop to settle %s, then follows where she settled", async (_, outcome, at, after) => {
  const { ops, settle, performance } = setup("right", { unsettled: true, ...at });
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(5000);
  const whileUnsettled = [...ops];
  settle(outcome);
  await vi.advanceTimersByTimeAsync(0);

  expect([whileUnsettled, unordered(ops.slice(whileUnsettled.length))]).toEqual([
    ["filler pause"],
    unordered([...after]),
  ]);
  performance.dispose();
});

it("lets go of the point, gives the body back to thinking and resumes the filler once no card takes an answer", async () => {
  const { ops, performance } = setup("left");
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(1100);
  const shown = ops.length;
  performance.cardsChanged([PLUGIN_BUSY]);
  const released = ops.slice(shown);

  expect(unordered(released)).toEqual(
    unordered(["let go of the kept motion", "resume thinking", "filler resume", "send 1 for Rin"]),
  );
  expect(inOrder(released, ["let go of the kept motion", "resume thinking"])).toEqual([
    "let go of the kept motion",
    "resume thinking",
  ]);
  performance.dispose();
});

it("cancels the delayed open and the line when Stop empties the cards before the window opens", async () => {
  const { ops, performance } = setup("left");
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(500);
  const pointing = ops.length;
  const beforeStop = [...ops];
  performance.cardsChanged([]);
  await vi.advanceTimersByTimeAsync(5000);
  const stopped = ops.slice(pointing);

  expect([unordered(beforeStop), unordered(stopped)]).toEqual([
    unordered(["filler pause", "end the stroll", GUIDE, "prepare"]),
    unordered(["let go of the kept motion", "resume thinking", "filler resume", "close"]),
  ]);
  expect(inOrder(stopped, ["let go of the kept motion", "resume thinking"])).toEqual([
    "let go of the kept motion",
    "resume thinking",
  ]);
  performance.dispose();
});

it("waits for another card to reopen the Ask window after early creation fails", async () => {
  const { ops, failOpen, performance } = setup("left");
  const sent = () => ops.filter((op) => op.startsWith("send"));
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(500);
  expect(ops).toContain("prepare");
  failOpen();
  await vi.advanceTimersByTimeAsync(5000);
  expect(sent()).toEqual([]);

  performance.cardsChanged([SETTINGS, ASK]);
  expect(sent()).toEqual(["send 2 for Rin"]);
  performance.dispose();
});

it("opens the window and says the line once a let-go drag never reports where she came to rest", async () => {
  const drag = createDragState();
  const { ops, shown, performance } = setup("right", { drag });
  drag.set(true);
  drag.set(false);
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(60_000);
  shown(true);

  expect(ops).toEqual(expect.arrayContaining(["send 1 for Rin", "say Can you allow this?"]));
  performance.dispose();
});

it("ignores a rest reported while she is grabbed again, and follows the next drop's rest", async () => {
  const drag = createDragState();
  const { ops, performance } = setup("right", { drag });
  drag.set(true);
  drag.set(false);
  drag.set(true);
  // The first drop's fall, cut short by the new grab, reports while she is held.
  drag.settled("floor");
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(5000);
  const whileHeld = [...ops];
  drag.set(false);
  drag.settled("sat");
  await vi.advanceTimersByTimeAsync(0);

  expect([whileHeld, unordered(ops.slice(whileHeld.length))]).toEqual([
    ["filler pause"],
    ["send 1 for Rin"],
  ]);
  performance.dispose();
});

it("leans her bubble's tail toward the window while it shows, and back once it is hidden", async () => {
  const { ops, shown, performance } = setup("left");
  const tails = (from: number, to = ops.length) =>
    ops.slice(from, to).filter((op) => op.startsWith("tail"));
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(1100);
  const beforeShow = ops.length;
  shown(true);
  const beforeHide = ops.length;
  shown(false);

  expect([tails(0, beforeShow), tails(beforeShow, beforeHide), tails(beforeHide)]).toEqual([
    [],
    ["tail left"],
    ["tail right"],
  ]);
  performance.dispose();
});

it("keeps a window already showing up to date while she waits for her drop to come to rest", async () => {
  const drag = createDragState();
  const { ops, performance } = setup("left", { drag });
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(1100);
  performance.cardsChanged([PLUGIN_BUSY]);
  drag.set(true);
  const waiting = ops.length;
  performance.cardsChanged([PLUGIN_BUSY, { ...SETTINGS, request_id: "s2" }]);
  performance.cardsChanged([PLUGIN_BUSY, { ...SETTINGS, request_id: "s2" }, ASK]);

  expect(ops.slice(waiting).filter((op) => op.startsWith("send"))).toEqual([
    "send 2 for Rin",
    "send 3 for Rin",
  ]);
  performance.dispose();
});

it("a busy start with a pending drop opens the window with no point and no aside", async () => {
  const { ops, performance } = setup("right", { unsettled: true, busy: true });
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(0);

  expect(ops).toEqual(["filler pause", "send 1 for Rin"]);
  performance.dispose();
});

it("a start that turns busy before the window is shown speaks no aside", async () => {
  const { ops, shown, setBusy, performance } = setup("right");
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(1100);
  const atSend = ops.length;
  setBusy(true);
  shown(true);

  expect(ops.slice(atSend)).toEqual(["tail right"]);
  performance.dispose();
});

it("a start that turns busy while the side resolves opens with no point and no aside", async () => {
  const { ops, shown, setBusy, resolveSide, performance } = setup("right", {
    deferredSide: true,
  });
  performance.cardsChanged([SETTINGS]);
  setBusy(true);
  resolveSide();
  await vi.advanceTimersByTimeAsync(0);

  expect(ops).toEqual(["filler pause", "send 1 for Rin"]);
  shown(true);
  expect(ops).toEqual(["filler pause", "send 1 for Rin", "tail right"]);
  performance.dispose();
});

it("waits for the sentence she speaks to end before she points at the card and asks through the break-off", async () => {
  const { ops, shown, breaks, hold, performance } = setup("right", { speechOwed: true });
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(0);
  const atHold = [...ops];
  hold("held");
  await vi.advanceTimersByTimeAsync(1099);
  const beforeSend = ops.length;
  await vi.advanceTimersByTimeAsync(1);
  const atSend = ops.slice(beforeSend);
  shown(true);

  expect({
    atHold,
    afterHold: unordered(ops.slice(atHold.length, beforeSend)),
    atSend,
    afterShow: unordered(ops.slice(beforeSend + atSend.length)),
    said: breaks.flatMap((one) => one.say),
    saidTiers: breaks.flatMap((one) => one.tiers),
  }).toEqual({
    atHold: ["filler pause"],
    afterHold: unordered(["end the stroll", GUIDE_MIRRORED, "prepare"]),
    atSend: ["send 1 for Rin"],
    afterShow: unordered(["tail right"]),
    said: ["Back to this one?"],
    saidTiers: ["ask_allow_interject"],
  });
  expect(inOrder(ops, ["end the stroll", GUIDE_MIRRORED])).toEqual([
    "end the stroll",
    GUIDE_MIRRORED,
  ]);
  performance.dispose();
});

it("says one resume line and lets go once the last card leaves a broken-off performance", async () => {
  const { ops, shown, breaks, hold, performance } = setup("right", { speechOwed: true });
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(0);
  hold("held");
  await vi.advanceTimersByTimeAsync(1100);
  shown(true);
  const beforeEmpty = ops.length;
  performance.cardsChanged([]);

  expect(unordered(ops.slice(beforeEmpty))).toEqual(
    unordered(["let go of the kept motion", "resume thinking", "filler resume", "close"]),
  );
  expect(breaks.map((one) => one.release)).toEqual([["Where was I? Ah."]]);
  performance.dispose();
});

it("opens the window with no point and no line when her speech is cut before it holds", async () => {
  const { ops, shown, breaks, hold, performance } = setup("right", { speechOwed: true });
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(0);
  hold("cut");
  await vi.advanceTimersByTimeAsync(5000);
  const beforeShow = [...ops];
  shown(true);

  expect([beforeShow, ops.slice(beforeShow.length), breaks.flatMap((one) => one.say)]).toEqual([
    ["filler pause", "send 1 for Rin"],
    ["tail right"],
    [],
  ]);
  performance.dispose();
});

it("cancels the hold with no point when the card goes before her sentence ends", async () => {
  const { ops, breaks, performance } = setup("right", { speechOwed: true });
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(0);
  const atHold = ops.length;
  performance.cardsChanged([]);

  expect(unordered(ops.slice(atHold))).toEqual(unordered(["filler resume", "close"]));
  expect(breaks.map((one) => one.release)).toEqual([["Where was I? Ah."]]);
  performance.dispose();
});

it("speaks no ask line when her reply starts before the window shows", async () => {
  const { ops, shown, setSpeechOwed, performance } = setup("right");
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(0);
  // Her reply starts between the point and the window.
  setSpeechOwed(true);
  await vi.advanceTimersByTimeAsync(1100);
  const atSend = ops.length;
  shown(true);

  expect(ops.slice(atSend)).toEqual(["tail right"]);
  performance.dispose();
});

it("speaks no ask line when a partial utterance opens before the window shows", async () => {
  const { ops, shown, setOpenUtterance, performance } = setup("right");
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(0);
  setOpenUtterance(true);
  await vi.advanceTimersByTimeAsync(1100);
  const atSend = ops.length;
  shown(true);

  expect(ops.slice(atSend)).toEqual(["tail right"]);
  performance.dispose();
});

it("speaks no ask line over the reply that cut the break-off", async () => {
  const { ops, shown, breaks, hold, performance } = setup("right", { speechOwed: true });
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(0);
  hold("held");
  await vi.advanceTimersByTimeAsync(1100);
  const atCut = ops.length;
  // A new turn cuts the hold, and her reply speaks on.
  breaks[0]?.cut();
  await vi.advanceTimersByTimeAsync(0);
  shown(true);

  expect([ops.slice(atCut), breaks.flatMap((one) => one.say)]).toEqual([["tail right"], []]);
  performance.dispose();
});

it("releases the hold when the window fails to open", async () => {
  const { ops, failOpen, breaks, hold, performance } = setup("right", { speechOwed: true });
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(0);
  hold("held");
  await vi.advanceTimersByTimeAsync(1100);
  const atFail = ops.length;
  failOpen();

  expect([ops.slice(atFail), breaks.map((one) => one.release)]).toEqual([
    ["tail right"],
    [["Where was I? Ah."]],
  ]);
  performance.dispose();
});

it("releases the point and the break-off once when the user hides the window", async () => {
  const { ops, shown, breaks, hold, performance } = setup("right", { speechOwed: true });
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(0);
  hold("held");
  await vi.advanceTimersByTimeAsync(1100);
  shown(true);
  const beforeHide = ops.length;

  // The real window reports it no longer shows before the hide reaches her performance.
  shown(false);
  performance.windowHidden();
  performance.cardsChanged([]);

  expect(ops.slice(beforeHide)).toEqual([
    "tail right",
    "let go of the kept motion",
    "resume thinking",
    "filler resume",
    "close",
  ]);
  expect(breaks.map((one) => one.release)).toEqual([["Where was I? Ah."]]);
  performance.dispose();
});

it.each<[string, AskWindowFrame, string, FillerTier | undefined]>([
  [
    "a Settings request",
    { ...SETTINGS, why: "Checking your screen." },
    "Checking your screen.",
    undefined,
  ],
  [
    "a local access request",
    { ...LOCAL, why: "Reading your notes." },
    "Reading your notes.",
    undefined,
  ],
  [
    "a Plugin request",
    { ...PLUGIN, why: "Adding the calendar plugin." },
    "Adding the calendar plugin.",
    undefined,
  ],
  ["a multi-question Ask with a title", ASK_MULTI, "Which setup?", undefined],
  ["a multi-question Ask without a title", ASK_MULTI_NO_TITLE, "Which one?", "ask_choose"],
  [
    "a Settings request with a blank why",
    { ...SETTINGS, why: "   " },
    "Can you allow this?",
    "ask_allow",
  ],
  ["a Plugin request without a why", PLUGIN, "Can you allow this?", "ask_allow"],
])("speaks the %s card's words once shown", async (_, card, line, tier) => {
  const { ops, saidTiers, shown, performance } = setup("right", { perched: true });
  performance.cardsChanged([card]);
  await vi.advanceTimersByTimeAsync(0);
  shown(true);
  const said = ops.filter((op) => op.startsWith("say ")).map((op) => op.slice(4));
  expect([said, saidTiers]).toEqual([[line], [tier]]);
  performance.dispose();
});

it.each<[string, string, string[], Array<FillerTier | undefined>]>([
  [
    "collapses whitespace and strips context tags",
    "  Checking\n<observation>your</observation>  screen. ",
    ["Checking your screen."],
    [undefined],
  ],
  ["caps speech at 200 code points", "😀".repeat(201), ["😀".repeat(200)], [undefined]],
  ["stays silent on the bare silence token", "  [SILENT]  ", [], []],
  [
    "speaks [SILENT] when a context tag follows it",
    "[SILENT]<observation>",
    ["[SILENT]"],
    [undefined],
  ],
])("when the words are %s", async (_, why, said, tiers) => {
  const { ops, saidTiers, shown, performance } = setup("right", { perched: true });
  performance.cardsChanged([{ ...SETTINGS, why }]);
  await vi.advanceTimersByTimeAsync(0);
  shown(true);
  const spoken = ops.filter((op) => op.startsWith("say ")).map((op) => op.slice(4));
  expect([spoken, saidTiers]).toEqual([said, tiers]);
  performance.dispose();
});

it.each([
  ["active speech", { speechOwed: true }],
  ["a partial open utterance", { openUtterance: true }],
] as const)("breaks off over %s to speak the card's why and resumes once the cards empty", async (_, options) => {
  const { breaks, shown, hold, performance } = setup("right", options);
  performance.cardsChanged([{ ...SETTINGS, why: "Let me check your files." }]);
  await vi.advanceTimersByTimeAsync(0);
  hold("held");
  await vi.advanceTimersByTimeAsync(1099);
  await vi.advanceTimersByTimeAsync(1);
  shown(true);
  performance.cardsChanged([]);

  expect({
    said: breaks.flatMap((one) => one.say),
    tiers: breaks.flatMap((one) => one.tiers),
    release: breaks.map((one) => one.release),
  }).toEqual({
    said: ["Let me check your files."],
    tiers: [undefined],
    release: [["Where was I? Ah."]],
  });
  performance.dispose();
});

it("speaks the card that replaced the first during the point, never the dropped one", async () => {
  const { ops, shown, performance } = setup("right");
  const first = { ...SETTINGS, request_id: "req_a", why: "First" };
  const second = { ...SETTINGS, request_id: "req_b", why: "Second" };
  performance.cardsChanged([first]);
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(600);
  performance.cardsChanged([second]);
  await vi.advanceTimersByTimeAsync(500);
  shown(true);

  const said = ops.filter((op) => op.startsWith("say ")).map((op) => op.slice(4));
  expect(said).toEqual(["Second"]);
  performance.dispose();
});

it("ignores a stale shown confirmation after a newer send and speaks once that revision confirms", async () => {
  const { ops, sends, shown, performance } = setup("right", {
    perched: true,
    manualConfirm: true,
  });
  const first = { ...SETTINGS, request_id: "req_a", why: "First" };
  const second = { ...SETTINGS, request_id: "req_b", why: "Second" };
  performance.cardsChanged([first]);
  await vi.advanceTimersByTimeAsync(0);
  performance.cardsChanged([second]);
  const staleRevision = sends[0]?.revision ?? -1;
  const freshRevision = sends.at(-1)?.revision ?? -2;
  shown(true);
  performance.cardShown("settings_request:req_a", staleRevision);
  const afterStale = ops.filter((op) => op.startsWith("say "));
  performance.cardShown("settings_request:req_b", freshRevision);
  const afterFresh = ops.filter((op) => op.startsWith("say "));

  expect([afterStale, afterFresh]).toEqual([[], ["say Second"]]);
  performance.dispose();
});

it("switches to the waiting Ask over a failed Plugin page and never speaks it on the failed page's confirmation", async () => {
  const { ops, sends, shown, performance } = setup("right", {
    perched: true,
    manualConfirm: true,
  });
  const failed: PluginRequestFrame = {
    ...PLUGIN_BUSY,
    request_id: "pf",
    phase: "failed",
    reason: "elapsed",
  };
  performance.cardsChanged([failed]);
  performance.cardsChanged([failed, ASK]);
  await vi.advanceTimersByTimeAsync(0);
  const latest = sends.at(-1)!;
  const revision = latest.revision!;
  shown(true);
  performance.cardShown("plugin_request:pf", revision);
  const afterFailedPage = ops.filter((op) => op.startsWith("say "));
  performance.cardShown("ask:a1", revision);
  const afterAsk = ops.filter((op) => op.startsWith("say "));

  expect({ focusKey: latest.focusKey, afterFailedPage, afterAsk }).toEqual({
    focusKey: "ask:a1",
    afterFailedPage: [],
    afterAsk: ["say Which folder?"],
  });
  performance.dispose();
});

it("reopens a failed open on retry with a fresh revision and speaks the confirmed card's words", async () => {
  const { ops, sends, failOpen, shown, performance } = setup("right");
  performance.cardsChanged([{ ...SETTINGS, why: "Checking your screen." }]);
  await vi.advanceTimersByTimeAsync(1100);
  failOpen();
  performance.retryOpen();
  shown(true);

  const said = ops.filter((op) => op.startsWith("say ")).map((op) => op.slice(4));
  expect([sends.map((one) => one.revision), said]).toEqual([[1, 2], ["Checking your screen."]]);
  performance.dispose();
});
