/** ask-performance.test.ts — her side of a first card: the filler pauses, she points to her Ask window, it opens, she says an ask line; she lets go once no card waits for an answer. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DropSettle } from "../../dispatcher/sources/gesture/window-drop/window-drop-source";
import type { AskFrame } from "../../io/chat/push/push-frames";
import type { PluginRequestFrame } from "../../io/chat/tools/plugins/plugin-request-frame";
import type { SettingsRequestFrame } from "../../io/chat/tools/run/settings-request-frame";
import { type AskPerformanceDeps, createAskPerformance } from "./ask-performance";

const SETTINGS: SettingsRequestFrame = {
  type: "settings_request",
  request_id: "s1",
  name: "Rin",
  changes: [],
};
const ASK: AskFrame = {
  type: "ask",
  ask: { ask_id: "a1", prompt: "Which folder?", choices: [], text: true },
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
  { unsettled = false, perched = false, peeking = false } = {},
) {
  const ops: string[] = [];
  const settles = new Set<(outcome: DropSettle) => void>();
  const state = { open: false, unsettled };
  const deps: AskPerformanceDeps = {
    window: {
      send: (frames) => {
        state.open = true;
        ops.push(`send ${frames.frames.length} for ${frames.name}`);
      },
      close: () => {
        state.open = false;
        ops.push("close");
      },
      isOpen: () => state.open,
      side: () => "right",
      resolveSide: () => Promise.resolve(side),
    },
    name: () => "Rin",
    renderer: {
      playMotion: (motion) => ops.push(`motion ${JSON.stringify(motion)}`),
      setMotionMirror: (on) => ops.push(`mirror ${on}`),
      releaseKeptMotion: () => ops.push("let go of the kept motion"),
    },
    filler: {
      pause: () => ops.push("filler pause"),
      resume: () => ops.push("filler resume"),
    },
    resumeThinking: () => ops.push("resume thinking"),
    speech: { speakAside: (text) => ops.push(`say ${text}`) },
    lines: () => ({ ask_allow: ["Can you allow this?"], ask_choose: ["Which one?"] }),
    leanTail: (to) => ops.push(`tail ${to}`),
    isDropUnsettled: () => state.unsettled,
    onDropSettled: (cb) => {
      settles.add(cb);
      return () => settles.delete(cb);
    },
    isPerched: () => perched,
    isPeeking: () => peeking,
  };
  const settle = (outcome: DropSettle) => {
    state.unsettled = false;
    for (const cb of [...settles]) cb(outcome);
  };
  return { ops, settle, performance: createAskPerformance(deps) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("pauses the filler, points to a window on her left, opens it 1 100 ms after the cue, then says an allow line", async () => {
  const { ops, performance } = setup("left");
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(1099);
  const beforeOpen = [...ops];
  await vi.advanceTimersByTimeAsync(1);

  expect(beforeOpen).toEqual([
    "filler pause",
    "tail left",
    "mirror true",
    'motion {"id":"guide","keep":true}',
    "mirror false",
  ]);
  expect(ops.slice(beforeOpen.length)).toEqual(["send 1 for Rin", "say Can you allow this?"]);
  performance.dispose();
});

it.each([
  ["an Ask", ASK, {}, "Which one?"],
  ["a request while she sits on a window", SETTINGS, { perched: true }, "Can you allow this?"],
  ["a request while she peeks", SETTINGS, { peeking: true }, "Can you allow this?"],
] as const)("opens the window at once with no gesture for %s, and says its line", async (_, card, at, line) => {
  const { ops, performance } = setup("right", at);
  performance.cardsChanged([card]);
  await vi.advanceTimersByTimeAsync(0);

  expect(ops).toEqual(["filler pause", "tail right", "send 1 for Rin", `say ${line}`]);
  performance.dispose();
});

it("starts again when an answerable card joins an open window that held none, sending it at once", async () => {
  const { ops, performance } = setup("left");
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(1100);
  performance.cardsChanged([PLUGIN_BUSY]);
  const again = ops.length;
  performance.cardsChanged([PLUGIN_BUSY, { ...SETTINGS, request_id: "s2" }]);
  await vi.advanceTimersByTimeAsync(0);

  expect(ops.slice(again)).toEqual([
    "filler pause",
    "tail left",
    "mirror true",
    'motion {"id":"guide","keep":true}',
    "mirror false",
    "send 2 for Rin",
    "say Can you allow this?",
  ]);
  performance.dispose();
});

// The reads before the drop settles are stale, so each row reads the opposite of where she settles.
it.each([
  [
    "on the floor",
    "floor",
    { perched: true },
    ["tail right", "mirror false", 'motion {"id":"guide","keep":true}', "mirror false"],
  ],
  ["on a window's top", "sat", {}, ["tail right", "send 1 for Rin", "say Can you allow this?"]],
  ["peeking", "peeked", {}, ["tail right", "send 1 for Rin", "say Can you allow this?"]],
] as const)("waits for a drop to settle %s, then follows where she settled", async (_, outcome, at, after) => {
  const { ops, settle, performance } = setup("right", { unsettled: true, ...at });
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(5000);
  const whileUnsettled = [...ops];
  settle(outcome);
  await vi.advanceTimersByTimeAsync(0);

  expect([whileUnsettled, ops.slice(whileUnsettled.length)]).toEqual([["filler pause"], after]);
  performance.dispose();
});

it("lets go of the point, gives the body back to thinking and resumes the filler once no card takes an answer", async () => {
  const { ops, performance } = setup("left");
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(1100);
  const shown = ops.length;
  performance.cardsChanged([PLUGIN_BUSY]);

  expect(ops.slice(shown)).toEqual([
    "tail right",
    "let go of the kept motion",
    "resume thinking",
    "filler resume",
    "send 1 for Rin",
  ]);
  performance.dispose();
});

it("cancels the delayed open and the line when Stop empties the cards before the window opens", async () => {
  const { ops, performance } = setup("left");
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(500);
  const pointing = ops.length;
  performance.cardsChanged([]);
  await vi.advanceTimersByTimeAsync(5000);

  expect(ops.slice(pointing)).toEqual([
    "tail right",
    "let go of the kept motion",
    "resume thinking",
    "filler resume",
    "close",
  ]);
  performance.dispose();
});
