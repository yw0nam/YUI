/**
 * look-away.test.ts — her brief look away from a cursor that comes near while her Mood or Closeness
 * rejects it, through `createLookAway` with a fake cursor poll, the real Playful gate, fake
 * timers and a recording renderer.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Closeness, EmotionId, Posture, ReactionMarkId } from "../../../contract";
import type { CursorSource, Vec2 } from "../../../io/window/pet/cursor-source";
import type { Renderer } from "../../../renderer";
import type { MoodEmotion } from "../../../settings/mood/mood-store";
import { createPlayfulGate } from "../dispatcher/playful-gate";
import { createLookAway } from "./look-away";

const COOLDOWN_MS = 30_000;
/** charHpx is 100: enter at 22 px, leave at 34 px. */
const NEAR_LEFT: Vec2 = { x: -10, y: 0 };
const NEAR_RIGHT: Vec2 = { x: 10, y: 0 };
const FAR: Vec2 = { x: 100, y: 0 };
const TURN_LEFT = { yawDeg: 34, pitchDeg: -6 };
const TURN_RIGHT = { yawDeg: -34, pitchDeg: -6 };

type TapPoints = NonNullable<ReturnType<Renderer["getTapPoints"]>>;
type CurrentMotion = ReturnType<Renderer["getCurrentMotion"]>;
const IDLE: NonNullable<CurrentMotion> = {
  id: "idle",
  vrma_path: "/motions/idle.vrma",
  kind: "ambient",
  transient: false,
};

function setup(opts: { mood?: MoodEmotion | null; closeness?: Closeness } = {}) {
  const state = {
    mood: (opts.mood ?? null) as MoodEmotion | null,
    closeness: (opts.closeness ?? "neutral") as Closeness,
    clickThrough: false,
    free: true,
    posture: "standing" as Posture["state"],
    motion: IDLE as CurrentMotion,
    attention: false,
    faceHeld: false,
    playful: true,
    tapPoints: {
      head: { x: 0, y: 0 },
      chest: { x: 0, y: 120 },
      hips: null,
      charHpx: 100,
    } as TapPoints | null,
  };
  const calls = {
    gaze: [] as Array<{ yawDeg: number; pitchDeg: number } | null>,
    faces: [] as EmotionId[],
    marks: [] as ReactionMarkId[],
    released: [] as EmotionId[],
  };
  const gate = createPlayfulGate({
    playfulEnabled: () => state.playful,
    reducedMotion: () => false,
    dnd: () => false,
    stepAside: () => false,
    presenting: () => false,
    fullscreen: () => false,
    frontmostApp: () => null,
    excludedApps: { includes: () => false },
    getConfig: () => ({
      resist_cooldown_ms: 1_800_000,
      control_reaction_cooldown_ms: 1_800_000,
      look_away_cooldown_ms: COOLDOWN_MS,
      window_kick_cooldown_ms: 1_800_000,
      window_push_wait_min: [20, 40],
      window_push_idle_ms: 10_000,
    }),
  });
  const listeners = new Set<(pos: Vec2 | null) => void>();
  const cursor: Pick<CursorSource, "subscribe"> = {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const stage = new EventTarget();
  const lookAway = createLookAway({
    playfulGate: gate,
    mood: {
      read: () =>
        state.mood === null
          ? null
          : {
              emotion_id: state.mood,
              band: "high",
              reason: "a test Mood",
              updated_at: 0,
              floor_at: Number.MAX_SAFE_INTEGER,
            },
    },
    closeness: () => state.closeness,
    clickThrough: () => state.clickThrough,
    availability: { isFree: () => state.free },
    posture: () => state.posture,
    renderer: {
      getTapPoints: () => state.tapPoints,
      setGazeAversion: (aversion) => {
        calls.gaze.push(aversion);
      },
      showFaceIfResting: (signal) => {
        calls.faces.push(signal.id);
        if (state.faceHeld) return null;
        return {
          release: () => {
            calls.released.push(signal.id);
          },
          releaseAfterHold: () => {
            calls.released.push(signal.id);
          },
        };
      },
      showReactionMark: (mark) => {
        calls.marks.push(mark);
      },
      isAttentionActive: () => state.attention,
      getCurrentMotion: () => state.motion,
    },
  });
  lookAway.watch(cursor, stage);
  return {
    gate,
    lookAway,
    state,
    calls,
    cursor,
    stage,
    sample(pos: Vec2 | null) {
      for (const listener of [...listeners]) listener(pos);
    },
    press() {
      stage.dispatchEvent(new Event("pointerdown"));
    },
    advance(ms: number) {
      vi.advanceTimersByTime(ms);
    },
    subscriberCount: () => listeners.size,
  };
}

type Harness = ReturnType<typeof setup>;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("createLookAway — starting", () => {
  it.each<
    [
      string,
      { mood?: MoodEmotion | null; closeness?: Closeness },
      Vec2,
      { yawDeg: number; pitchDeg: number },
      EmotionId,
      ReactionMarkId,
    ]
  >([
    ["angry Mood, cursor left", { mood: "angry" }, NEAR_LEFT, TURN_LEFT, "angry", "anger"],
    ["angry Mood, cursor right", { mood: "angry" }, NEAR_RIGHT, TURN_RIGHT, "angry", "anger"],
    [
      "embarrassed Mood, cursor left",
      { mood: "embarrassed" },
      NEAR_LEFT,
      TURN_LEFT,
      "embarrassed",
      "blush",
    ],
    [
      "embarrassed Mood, cursor right",
      { mood: "embarrassed" },
      NEAR_RIGHT,
      TURN_RIGHT,
      "embarrassed",
      "blush",
    ],
    [
      "distant Closeness, cursor left",
      { closeness: "distant" },
      NEAR_LEFT,
      TURN_LEFT,
      "angry",
      "anger",
    ],
    [
      "distant Closeness, cursor right",
      { closeness: "distant" },
      NEAR_RIGHT,
      TURN_RIGHT,
      "angry",
      "anger",
    ],
  ])("fires once after the dwell on %s, then gives gaze and face back", (_name, qualifier, pos, turn, face, mark) => {
    const h = setup(qualifier);

    h.sample(pos);
    h.advance(249);
    expect(h.calls.gaze).toEqual([]);
    h.advance(1);
    expect(h.calls.gaze).toEqual([turn]);
    expect(h.calls.faces).toEqual([face]);
    expect(h.calls.marks).toEqual([mark]);
    h.advance(2_199);
    expect(h.calls.gaze).toEqual([turn]);
    h.advance(1);
    expect(h.calls.gaze).toEqual([turn, null]);
    expect(h.calls.released).toEqual([face]);
  });

  it("fires near her chest too, and while she sits", () => {
    const h = setup({ mood: "angry" });
    h.state.posture = "sitting";
    h.state.motion = {
      id: "window_sit",
      vrma_path: "/motions/window_sit.vrma",
      kind: "state",
      transient: false,
    };

    h.sample({ x: 10, y: 120 });
    h.advance(250);
    expect(h.calls.gaze).toEqual([TURN_RIGHT]);
  });

  it("waits for the dwell however often the cursor is sampled", () => {
    const h = setup({ mood: "angry" });

    h.sample(NEAR_LEFT);
    h.advance(100);
    h.sample(NEAR_LEFT);
    expect(h.calls.gaze).toEqual([]);
    h.advance(150);
    h.sample(NEAR_LEFT);
    expect(h.calls.gaze).toEqual([TURN_LEFT]);
  });

  it("starts inside 0.22 of her height and starts again only from beyond 0.34", () => {
    const h = setup({ mood: "angry" });
    const visit = (x: number): void => {
      h.sample({ x, y: 0 });
      h.advance(250);
      h.sample({ x, y: 0 });
    };

    visit(24);
    expect(h.calls.gaze).toEqual([]);
    visit(20);
    expect(h.calls.gaze).toEqual([TURN_RIGHT]);
    h.advance(COOLDOWN_MS);
    h.sample({ x: 32, y: 0 });
    visit(20);
    expect(h.calls.gaze).toEqual([TURN_RIGHT, null]);
    h.sample({ x: 36, y: 0 });
    visit(20);
    expect(h.calls.gaze).toEqual([TURN_RIGHT, null, TURN_RIGHT]);
  });

  it("takes the side from her chest when her head is not on screen", () => {
    const h = setup({ mood: "angry" });
    h.state.tapPoints = { head: null, chest: { x: 50, y: 0 }, hips: null, charHpx: 100 };

    h.sample({ x: 40, y: 0 });
    h.advance(250);
    expect(h.calls.gaze).toEqual([TURN_LEFT]);
  });

  it.each<[string, (h: Harness) => void]>([
    [
      "she becomes busy",
      (h) => {
        h.state.free = false;
      },
    ],
    [
      "Click-through goes on",
      (h) => {
        h.state.clickThrough = true;
      },
    ],
    [
      "her Mood fades",
      (h) => {
        h.state.mood = null;
      },
    ],
  ])("does not fire when %s during the dwell", (_name, change) => {
    const h = setup({ mood: "angry" });

    h.advance(200);
    h.sample(NEAR_LEFT);
    h.advance(249);
    change(h);
    h.advance(50);
    h.sample(NEAR_LEFT);
    expect(h.calls.gaze).toEqual([]);
  });

  it("does nothing for a crossing shorter than the dwell, then fires on a resting approach", () => {
    const h = setup({ mood: "angry" });

    h.sample(NEAR_LEFT);
    h.advance(100);
    h.sample(FAR);
    h.advance(150);
    expect(h.calls.gaze).toEqual([]);
    h.sample(NEAR_LEFT);
    h.advance(250);
    h.sample(NEAR_LEFT);
    expect(h.calls.gaze).toEqual([TURN_LEFT]);
  });

  it("does not fire again while the cursor rests on her past the cooldown, and does after it leaves and returns", () => {
    const h = setup({ mood: "angry" });

    h.sample(NEAR_LEFT);
    h.advance(250);
    h.advance(2_200);
    expect(h.calls.gaze).toEqual([TURN_LEFT, null]);
    h.advance(COOLDOWN_MS + 1_000);
    expect(h.calls.gaze).toEqual([TURN_LEFT, null]);
    expect(h.calls.faces).toEqual(["angry"]);
    h.sample(FAR);
    h.sample(NEAR_RIGHT);
    h.advance(250);
    h.sample(NEAR_RIGHT);
    expect(h.calls.gaze).toEqual([TURN_LEFT, null, TURN_RIGHT]);
    expect(h.calls.faces).toEqual(["angry", "angry"]);
  });

  it.each<[string, (h: Harness) => () => void]>([
    [
      "the cooldown",
      (h) => {
        h.gate.markLookAway();
        return () => h.advance(COOLDOWN_MS);
      },
    ],
    [
      "not free",
      (h) => {
        h.state.free = false;
        return () => {
          h.state.free = true;
        };
      },
    ],
    [
      "a conversation phase",
      (h) => {
        h.state.attention = true;
        return () => {
          h.state.attention = false;
        };
      },
    ],
    [
      "walking",
      (h) => {
        h.state.posture = "walking";
        return () => {
          h.state.posture = "standing";
        };
      },
    ],
    [
      "a reactive motion",
      (h) => {
        h.state.motion = {
          id: "wave",
          vrma_path: "/motions/wave.vrma",
          kind: "reactive",
          transient: false,
        };
        return () => {
          h.state.motion = IDLE;
        };
      },
    ],
    [
      "a one-shot motion",
      (h) => {
        h.state.motion = {
          id: "quit_take",
          vrma_path: "/motions/quit_take.vrma",
          kind: "oneshot",
          transient: false,
        };
        return () => {
          h.state.motion = IDLE;
        };
      },
    ],
  ])("uses up the approach when blocked at entry by %s, and stays spent when the block lifts", (_name, block) => {
    const h = setup({ mood: "angry" });
    const lift = block(h);

    h.sample(NEAR_LEFT);
    lift();
    h.advance(250);
    h.sample(NEAR_LEFT);
    h.advance(250);
    h.sample(NEAR_LEFT);
    expect(h.calls.gaze).toEqual([]);
    h.sample(FAR);
    h.sample(NEAR_LEFT);
    h.advance(250);
    h.sample(NEAR_LEFT);
    expect(h.calls.gaze).toEqual([TURN_LEFT]);
  });
});

describe("createLookAway — ending", () => {
  it.each<[string, (h: Harness) => void]>([
    ["a press", (h) => h.press()],
    [
      "a conversation phase starts",
      (h) => {
        h.state.attention = true;
        h.advance(250);
      },
    ],
    [
      "she is no longer free",
      (h) => {
        h.state.free = false;
        h.advance(250);
      },
    ],
    ["a null sample", (h) => h.sample(null)],
    [
      "null tap points",
      (h) => {
        h.state.tapPoints = null;
        h.sample(NEAR_LEFT);
      },
    ],
    [
      "her Mood is gone",
      (h) => {
        h.state.mood = null;
        h.advance(250);
      },
    ],
    [
      "Playful reactions goes off",
      (h) => {
        h.state.playful = false;
        h.advance(250);
      },
    ],
    ["dispose", (h) => h.lookAway.dispose()],
  ])("ends a running look-away and gives the face back at once on %s", (_name, stop) => {
    const h = setup({ mood: "angry" });

    h.sample(NEAR_LEFT);
    h.advance(250);
    expect(h.calls.gaze).toEqual([TURN_LEFT]);
    stop(h);
    expect(h.calls.gaze).toEqual([TURN_LEFT, null]);
    expect(h.calls.released).toEqual(["angry"]);
    h.advance(3_000);
    expect(h.calls.gaze).toEqual([TURN_LEFT, null]);
    expect(h.calls.released).toEqual(["angry"]);
  });

  it("spends the approach on a press during the dwell", () => {
    const h = setup({ mood: "angry" });

    h.sample(NEAR_LEFT);
    h.advance(100);
    h.press();
    h.advance(150);
    h.sample(NEAR_LEFT);
    h.advance(250);
    h.sample(NEAR_LEFT);
    expect(h.calls.gaze).toEqual([]);
    h.sample(FAR);
    h.sample(NEAR_LEFT);
    h.advance(250);
    h.sample(NEAR_LEFT);
    expect(h.calls.gaze).toEqual([TURN_LEFT]);
  });

  it("stays still for a press that lands before the first near sample, however long it is held", () => {
    const h = setup({ mood: "angry" });

    h.sample(FAR);
    h.press();
    h.sample(NEAR_LEFT);
    h.advance(250);
    h.sample(NEAR_LEFT);
    h.advance(250);
    expect(h.calls.gaze).toEqual([]);
  });

  it("does not fire again for a cursor that stayed while a hold came and went", () => {
    const h = setup({ mood: "angry" });

    h.sample(NEAR_LEFT);
    h.advance(250);
    h.state.playful = false;
    h.advance(COOLDOWN_MS);
    h.state.playful = true;
    h.advance(250);
    h.sample(NEAR_LEFT);
    h.advance(250);
    h.sample(NEAR_LEFT);
    expect(h.calls.gaze).toEqual([TURN_LEFT, null]);
  });

  it("leaves a held face and its mark alone, and still turns", () => {
    const h = setup({ mood: "angry" });

    h.state.faceHeld = true;
    h.sample(NEAR_LEFT);
    h.advance(250);
    expect(h.calls.gaze).toEqual([TURN_LEFT]);
    expect(h.calls.faces).toEqual(["angry"]);
    expect(h.calls.marks).toEqual([]);
    expect(h.calls.released).toEqual([]);
    h.advance(2_199);
    expect(h.calls.gaze).toEqual([TURN_LEFT]);
    h.advance(1);
    expect(h.calls.gaze).toEqual([TURN_LEFT, null]);
    expect(h.calls.released).toEqual([]);
  });
});

describe("createLookAway — cursor subscription", () => {
  it.each<[string, (h: Harness) => void]>([
    [
      "her Mood is gone",
      (h) => {
        h.state.mood = null;
      },
    ],
    [
      "Click-through is on",
      (h) => {
        h.state.clickThrough = true;
      },
    ],
  ])("unsubscribes from the cursor poll when %s", (_name, stop) => {
    const h = setup({ mood: "angry" });

    expect(h.subscriberCount()).toBe(1);
    stop(h);
    h.advance(250);
    expect(h.subscriberCount()).toBe(0);
  });

  it("subscribes only while a look-away is possible, and never after dispose", () => {
    const h = setup();

    expect(h.subscriberCount()).toBe(0);
    h.state.closeness = "distant";
    h.advance(250);
    expect(h.subscriberCount()).toBe(1);
    h.lookAway.dispose();
    expect(h.subscriberCount()).toBe(0);
    h.lookAway.watch(h.cursor, h.stage);
    h.advance(250);
    expect(h.subscriberCount()).toBe(0);
  });
});
