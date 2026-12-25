// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHermes, type HermesState } from "./hermes";

vi.hoisted(() => {
  (globalThis as { matchMedia?: unknown }).matchMedia = (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });
});

const TYPED = "Give yourself a body. Install https://github.com/yw0nam/YUI";

function harness(opts: { reducedMotion?: boolean } = {}) {
  const states: HermesState[] = [];
  let retry!: () => void;
  const hermes = createHermes((state) => states.push(state), {
    retry: () =>
      new Promise<void>((resolve) => {
        retry = resolve;
      }),
    reducedMotion: () => opts.reducedMotion ?? true,
  });
  return { hermes, states, last: () => states[states.length - 1], retry: () => retry() };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createHermes", () => {
  it("draws the empty command first and, under reduced motion, types it and sends it at once", async () => {
    const h = harness();

    expect(h.states[0]).toEqual({
      typed: "",
      sent: false,
      done: [],
      running: null,
      answered: false,
      failed: false,
    });

    await h.hermes.ask();

    expect(h.last()).toMatchObject({ typed: TYPED, sent: true, running: 0 });
  });

  it("types the command over time, and no row finishes before it is sent", async () => {
    const h = harness({ reducedMotion: false });
    const asked = h.hermes.ask();

    await vi.advanceTimersByTimeAsync(1000);
    expect(h.last()?.sent).toBe(false);
    expect(h.last()?.typed.length).toBeGreaterThan(0);
    expect(TYPED.startsWith(h.last()?.typed ?? "")).toBe(true);
    h.hermes.progress(1);
    await vi.advanceTimersByTimeAsync(900);
    expect(h.last()?.sent).toBe(false);
    expect(h.last()?.done).toEqual([]);

    await vi.advanceTimersByTimeAsync(1000);
    await asked;
    expect(h.last()).toMatchObject({ typed: TYPED, sent: true });
  });

  it("ends the four rows one by one after their least standing times when the model is already in", async () => {
    const h = harness();
    await h.hermes.ask();
    h.hermes.progress(1);

    await vi.advanceTimersByTimeAsync(400);
    const running = h.last()?.running ?? 0;
    expect(running).toBeGreaterThan(0.3);
    expect(running).toBeLessThan(0.4);
    expect(running).not.toBe(Math.round(running * 10) / 10);
    await vi.advanceTimersByTimeAsync(520);
    expect(h.last()).toMatchObject({ done: [0.9], running: 0 });
    await vi.advanceTimersByTimeAsync(1400);
    expect(h.last()).toMatchObject({ done: [0.9, 1.3] });
    await vi.advanceTimersByTimeAsync(2600);
    expect(h.last()).toMatchObject({
      done: [0.9, 1.3, 1.3, 1.3],
      running: null,
      answered: false,
    });
  });

  it("holds a row until the share reaches its point and counts the real seconds it stood", async () => {
    const h = harness();
    await h.hermes.ask();
    h.hermes.progress(0.05);

    await vi.advanceTimersByTimeAsync(2000);
    expect(h.last()?.done).toEqual([]);
    expect(h.last()?.running).toBeCloseTo(2, 1);

    h.hermes.progress(0.1);
    expect(h.last()).toMatchObject({ done: [2], running: 0 });

    await vi.advanceTimersByTimeAsync(1400);
    expect(h.last()?.done).toEqual([2]);
    expect(h.last()?.running).toBeCloseTo(1.33, 1);

    h.hermes.progress(0.35);
    expect(h.last()).toMatchObject({ done: [2, 1.4], running: 0 });
  });

  it("answers once all four rows are done", async () => {
    const h = harness();
    await h.hermes.ask();
    h.hermes.progress(1);
    let answered = false;
    void h.hermes.answered().then(() => {
      answered = true;
    });

    await vi.advanceTimersByTimeAsync(4800);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(answered).toBe(true);
    expect(h.last()).toMatchObject({ answered: true, running: null });
  });

  it("a failed download stops the rows until Try again, which starts them again", async () => {
    const h = harness();
    await h.hermes.ask();
    h.hermes.progress(0.2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.last()).toMatchObject({ failed: false, done: [0.9] });

    const failed = h.hermes.failed();
    expect(h.last()).toMatchObject({ failed: true, running: null, answered: false });
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.last()).toMatchObject({ failed: true, running: null, done: [0.9] });

    h.retry();
    await failed;
    expect(h.last()).toMatchObject({ failed: false, done: [], running: 0 });

    h.hermes.progress(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.last()).toMatchObject({ done: [0.9, 1.3, 1.3, 1.3], running: null });
  });
});
