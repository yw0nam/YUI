/** ask-performance.test.ts — her side of a first card: the filler pauses, she points to her Ask window, it opens, she says an ask line; she lets go once no card waits for an answer. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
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

function setup(side: "left" | "right", dragging = false) {
  const ops: string[] = [];
  const drops = new Set<() => void>();
  const state = { open: false, dragging };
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
    speech: {
      speakAsideAndWait: (text, options) => {
        ops.push(`say ${text} ${JSON.stringify(options)}`);
        return Promise.resolve("spoken");
      },
    },
    lines: () => ({ ask_allow: ["Can you allow this?"], ask_choose: ["Which one?"] }),
    leanTail: (to) => ops.push(`tail ${to}`),
    isDragging: () => state.dragging,
    onDragEnd: (cb) => {
      drops.add(cb);
      return () => drops.delete(cb);
    },
    isPerched: () => false,
    isPeeking: () => false,
  };
  const drop = () => {
    state.dragging = false;
    for (const cb of [...drops]) cb();
  };
  return { ops, drop, performance: createAskPerformance(deps) };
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
  ]);
  expect(ops.slice(beforeOpen.length)).toEqual([
    "send 1 for Rin",
    'say Can you allow this? {"keepMotion":true}',
  ]);
  performance.dispose();
});

it("opens the window at once for an Ask, with no gesture, and says a choose line", async () => {
  const { ops, performance } = setup("right");
  performance.cardsChanged([ASK]);
  await vi.advanceTimersByTimeAsync(0);

  expect(ops).toEqual([
    "filler pause",
    "tail right",
    "send 1 for Rin",
    'say Which one? {"keepMotion":true}',
  ]);
  performance.dispose();
});

it("waits for the drop before she points when the first card arrives mid-drag", async () => {
  const { ops, drop, performance } = setup("right", true);
  performance.cardsChanged([SETTINGS]);
  await vi.advanceTimersByTimeAsync(5000);
  const whileDragged = [...ops];
  drop();
  await vi.advanceTimersByTimeAsync(0);

  expect(whileDragged).toEqual(["filler pause"]);
  expect(ops.slice(whileDragged.length)).toEqual([
    "tail right",
    "mirror false",
    'motion {"id":"guide","keep":true}',
  ]);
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
    "mirror false",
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
    "mirror false",
    "let go of the kept motion",
    "resume thinking",
    "filler resume",
    "close",
  ]);
  performance.dispose();
});
