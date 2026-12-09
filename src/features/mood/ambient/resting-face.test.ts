/**
 * resting-face.test.ts — the face she keeps while no cue owns it, driven by the Mood.
 *
 * Pins when the rest is set and when the face eases to it, the one floor-crossing
 * timer, and the teardown, against a fake renderer, a fake Mood reader and fake timers.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ActiveMood } from "../../../settings/mood/mood-store";
import { createRestingFace } from "./resting-face";

function moodOf(overrides: Partial<ActiveMood> = {}): ActiveMood {
  return {
    emotion_id: "happy",
    band: "high",
    reason: "Finished the release checklist",
    updated_at: 0,
    floor_at: 60_000,
    ...overrides,
  };
}

function harness(opts: { mood?: ActiveMood; speech?: boolean; atRest?: boolean } = {}) {
  let clock = 0;
  let current: ActiveMood | null = opts.mood ?? null;
  let speech = opts.speech ?? false;
  let atRest = opts.atRest ?? true;
  const listeners = new Set<() => void>();
  const rests: Array<{ id: string; weight: number } | null> = [];
  const eases: number[] = [];
  const face = createRestingFace({
    mood: {
      read: (nowMs: number) => (current && nowMs >= current.floor_at ? null : current),
      subscribe: (cb: () => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    },
    renderer: {
      setRestingEmotion: (rest) => {
        rests.push(rest);
      },
      isEmotionAtRest: () => atRest,
      easeEmotionToRest: () => {
        eases.push(clock);
      },
    },
    hasOutstandingSpeech: () => speech,
    now: () => clock,
  });
  return {
    face,
    rests,
    eases,
    setMood(next: ActiveMood | null) {
      current = next;
      for (const cb of listeners) cb();
    },
    setSpeech(on: boolean) {
      speech = on;
    },
    setAtRest(on: boolean) {
      atRest = on;
    },
    advance(ms: number) {
      clock += ms;
      vi.advanceTimersByTime(ms);
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it("sets the rest and eases once when a Mood is already in force", () => {
  const h = harness({ mood: moodOf() });

  expect(h.rests).toEqual([{ id: "happy", weight: 0.35 }]);
  expect(h.eases).toHaveLength(1);
});

it("sets the rest without easing when a new Mood arrives while speech is outstanding", () => {
  const h = harness({ speech: true });

  h.setMood(moodOf());

  expect(h.rests).toEqual([null, { id: "happy", weight: 0.35 }]);
  expect(h.eases).toEqual([]);
});

it("sets the rest without easing when a cue owns the face", () => {
  const h = harness({ atRest: false });

  h.setMood(moodOf());

  expect(h.rests).toEqual([null, { id: "happy", weight: 0.35 }]);
  expect(h.eases).toEqual([]);
});

it("clears the rest at the floor crossing, eases once and leaves no timer", () => {
  const h = harness({ mood: moodOf() });
  expect(vi.getTimerCount()).toBe(1);

  h.advance(60_000);

  expect(h.rests.at(-1)).toBeNull();
  expect(h.eases).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(0);
});

it("clears the rest and eases when the Mood switch turns off", () => {
  const h = harness({ mood: moodOf() });

  h.setMood(null);

  expect(h.rests.at(-1)).toBeNull();
  expect(h.eases).toHaveLength(2);
});

it("clears the pending timer on dispose", () => {
  const h = harness({ mood: moodOf() });
  expect(vi.getTimerCount()).toBe(1);

  h.face.dispose();

  expect(vi.getTimerCount()).toBe(0);
});

it("keeps one pending timer across two Mood notifications", () => {
  const h = harness();

  h.setMood(moodOf());
  h.setMood(moodOf({ reason: "A second write" }));

  expect(vi.getTimerCount()).toBe(1);
});

it("holds a far floor on one timer and re-arms only once it fires", () => {
  const day = 24 * 60 * 60_000;
  const h = harness({ mood: moodOf({ floor_at: 30 * day }) });
  expect(h.rests).toHaveLength(1);
  expect(h.eases).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(1);

  vi.advanceTimersByTime(1000);
  expect(h.rests).toHaveLength(1);
  expect(h.eases).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(1);

  // A delay longer than setTimeout holds is bounded; the timer re-arms for what is left.
  h.advance(2 ** 31 - 1);
  expect(h.rests).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(1);
});
