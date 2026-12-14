/** The idle pool follows the active Mood, and the Relation-stage pool returns when the Mood clears. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../config/load";
import type { Renderer } from "../../renderer";
import type { ActiveMood } from "../../settings/mood/mood-store";
import { applyAvatarConfig } from "./wire-avatar";

const RELATION_POOL = ["/motions/calm.vrma", "/motions/idle_01.vrma"];
const HAPPY_POOL = ["/motions/happy_01.vrma", "/motions/happy_02.vrma"];

const CFG = {
  emotionRegistry: {},
  motions: {
    idle: {
      vrma_path: "/motions/calm.vrma",
      variants: RELATION_POOL,
      mood_variants: { happy: HAPPY_POOL },
    },
  },
  avatar: {
    tap: {},
    framing: {},
    gaze: {},
    hit_test: { alpha_threshold: 0.5 },
    available: [],
    vrm_url: "/vrms/AvatarSample_A.vrm",
  },
} as unknown as AppConfig;

function happyUntil(floorAt: number): ActiveMood {
  return { emotion_id: "happy", band: "high", reason: "test", updated_at: 0, floor_at: floorAt };
}

/** A Mood reader a test drives: a lasting Mood, the switch that silences it, and its floor crossing. */
function moodReader() {
  let current: ActiveMood | null = null;
  let enabled = true;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const cb of listeners) cb();
  };
  return {
    read: (nowMs: number) => (enabled && current && nowMs < current.floor_at ? current : null),
    subscribe: (cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    set(next: ActiveMood) {
      current = next;
      notify();
    },
    switchOff() {
      enabled = false;
      notify();
    },
  };
}

function harness() {
  const setIdleVariants = vi.fn();
  const renderer = {
    setEmotionRegistry: () => {},
    setIdleVariants,
    setMotionRegistry: () => {},
    setFaceHoldMs: () => {},
    setFraming: () => {},
    setGaze: () => {},
    setHitTestThreshold: () => {},
  } as unknown as Renderer;
  const mood = moodReader();
  applyAvatarConfig({
    cfg: CFG,
    getConfig: () => CFG,
    renderer,
    idleMotionSettings: { get: () => ({ disabled: [] }), subscribe: () => () => {} },
    getCloseness: () => "neutral",
    subscribeCloseness: () => () => {},
    vrmSelection: { setManifest: () => {} },
    mood,
    register: () => {},
  });
  return { mood, pools: () => setIdleVariants.mock.calls.map((call) => call[0]) };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("applyAvatarConfig — idle pool", () => {
  it("plays the active Mood's pool instead of the Relation-stage pool", () => {
    const h = harness();

    h.mood.set(happyUntil(60_000));

    expect(h.pools()).toEqual([RELATION_POOL, HAPPY_POOL]);
  });

  it("returns to the Relation-stage pool at the Mood's floor crossing", () => {
    const h = harness();
    h.mood.set(happyUntil(60_000));

    vi.advanceTimersByTime(60_000);

    expect(h.pools()).toEqual([RELATION_POOL, HAPPY_POOL, RELATION_POOL]);
  });

  it("returns to the Relation-stage pool when the Mood switch turns off", () => {
    const h = harness();
    h.mood.set(happyUntil(60_000));

    h.mood.switchOff();

    expect(h.pools()).toEqual([RELATION_POOL, HAPPY_POOL, RELATION_POOL]);
  });
});
