/** ask-performance.test.ts — her side of a card that takes an answer, once none did: the filler pauses, she points to her Ask window, it opens, she says an ask line; she lets go once no card takes an answer. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createDragState, type DragState } from "../../../ambient/locomotion/drag/drag-state";
import type { Posture } from "../../../contract";
import type { DropSettle } from "../../../dispatcher/sources/gesture/window-drop/window-drop-source";
import type { AskFrame } from "../../../io/chat/push/push-frames";
import type { PluginRequestFrame } from "../../../io/chat/tools/run/plugin-request-frame";
import type { SettingsRequestFrame } from "../../../io/chat/tools/run/settings-request-frame";
import { type AskPerformanceDeps, createAskPerformance } from "./ask-performance";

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
    drag,
  }: {
    unsettled?: boolean;
    perched?: boolean;
    peeking?: boolean;
    posture?: Posture["state"];
    strolling?: boolean;
    busy?: boolean;
    deferredSide?: boolean;
    drag?: DragState;
  } = {},
) {
  const ops: string[] = [];
  const settles = new Set<(outcome: DropSettle) => void>();
  const state = { open: false, unsettled, side: "right" as "left" | "right" };
  const shownListeners = new Set<(shown: boolean) => void>();
  let free = !busy;
  let releaseSide: (() => void) | null = null;
  const deps: AskPerformanceDeps = {
    window: {
      prepare: () => {
        state.open = true;
        ops.push("prepare");
      },
      send: (frames) => {
        state.open = true;
        ops.push(`send ${frames.frames.length} for ${frames.name}`);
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
      setMotionMirror: (on) => ops.push(`mirror ${on}`),
      releaseKeptMotion: () => ops.push("let go of the kept motion"),
    },
    cancelStroll: () => ops.push("end the stroll"),
    filler: {
      pause: () => ops.push("filler pause"),
      resume: () => ops.push("filler resume"),
    },
    resumeThinking: () => ops.push("resume thinking"),
    speech: { speakAside: (text) => ops.push(`say ${text}`) },
    lines: () => ({ ask_allow: ["Can you allow this?"], ask_choose: ["Which one?"] }),
    leanTail: (to) => ops.push(`tail ${to}`),
    // A real drag state when given; else a fake one the case settles itself.
    isDropUnsettled: drag ? drag.isUnsettled : () => state.unsettled,
    onDropSettled: drag
      ? drag.onSettled
      : (cb) => {
          settles.add(cb);
          return () => settles.delete(cb);
        },
    isPerched: () => perched,
    isPeeking: () => peeking,
    posture: () => posture,
    isStrolling: () => strolling,
    isInTurnReactionFree: () => free,
  };
  const settle = (outcome: DropSettle) => {
    state.unsettled = false;
    for (const cb of [...settles]) cb(outcome);
  };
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
    settle,
    shown,
    failOpen,
    setBusy: (next: boolean) => {
      free = !next;
    },
    resolveSide: () => releaseSide?.(),
    performance: createAskPerformance(deps),
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const GUIDE = 'motion {"id":"guide","keep":true}';

/** The ops, in any order. */
const unordered = (ops: string[]) => [...ops].sort();
/** The members of `run` among the ops, in the order they happened. */
const inOrder = (ops: string[], run: string[]) => ops.filter((op) => run.includes(op));

it.each([
  ["right", "standing", {}, ["end the stroll", "mirror true", GUIDE, "mirror false"]],
  ["left", "standing", {}, ["end the stroll", "mirror false", GUIDE, "mirror false"]],
  [
    "right",
    "strolling",
    { posture: "walking", strolling: true },
    ["end the stroll", "mirror true", GUIDE, "mirror false"],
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

it.each([
  ["an Ask", ASK, {}, "Which one?"],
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
  const { ops, shown, performance } = setup("left");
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
      "mirror false",
      GUIDE,
      "mirror false",
      "send 2 for Rin",
      "say Can you allow this?",
    ]),
  );
  expect(inOrder(started, ["end the stroll", GUIDE])).toEqual(["end the stroll", GUIDE]);
  performance.dispose();
});

// The reads before the drop settles are stale, so each row reads the opposite of where she settles.
it.each([
  [
    "on the floor",
    "floor",
    { perched: true },
    ["end the stroll", "mirror true", GUIDE, "mirror false", "prepare"],
  ],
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
    unordered(["filler pause", "end the stroll", "mirror false", GUIDE, "mirror false", "prepare"]),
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
