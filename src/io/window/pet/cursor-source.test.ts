/**
 * Tests for src/io/window/pet/cursor-source.ts — the one OS-cursor poll shared by gaze and the
 * click-through hit-test.
 *
 * Environment: node (vitest default) — a fake screen-point window and scheduler/doc seams drive
 * the poll.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCursorSource } from "./cursor-source";

type Cursor = { x: number; y: number } | null;

// ─── createCursorSource — Tauri poll ───────────────────────────────────────────

function fakeWindow(cursor = { x: 200, y: 300 }) {
  let movedCb: (() => void) | undefined;
  let resizedCb: (() => void) | undefined;
  let scaleCb: (() => void) | undefined;
  const unlistenMoved = vi.fn();
  const unlistenResized = vi.fn();
  const unlistenScaleChanged = vi.fn();
  return {
    cursorPoint: vi.fn(async (_fresh: boolean) => ({ ...cursor })),
    frame: vi.fn(async () => ({ x: 100, y: 200, width: 400, height: 300 })),
    onMoved: vi.fn(async (cb: () => void) => {
      movedCb = cb;
      return unlistenMoved;
    }),
    onResized: vi.fn(async (cb: () => void) => {
      resizedCb = cb;
      return unlistenResized;
    }),
    onScaleChanged: vi.fn(async (cb: () => void) => {
      scaleCb = cb;
      return unlistenScaleChanged;
    }),
    unlistenMoved,
    unlistenResized,
    unlistenScaleChanged,
    fireMoved: () => movedCb?.(),
    fireResized: () => resizedCb?.(),
    fireScaleChanged: () => scaleCb?.(),
  };
}
type FakeWin = ReturnType<typeof fakeWindow>;

function fakeDoc() {
  let cb: (() => void) | undefined;
  return {
    visibilityState: "visible" as "visible" | "hidden",
    addEventListener: vi.fn((_type: string, listener: () => void) => {
      cb = listener;
    }),
    removeEventListener: vi.fn(),
    fire: () => cb?.(),
  };
}
type FakeDoc = ReturnType<typeof fakeDoc>;

/** schedule() fires poll() without awaiting it — wait out its promise chain. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Drives the poll loop deterministically: `schedule` captures the latest callback + ms. */
function harness(win: FakeWin, doc: FakeDoc = fakeDoc(), intervalMs = 50) {
  const scheduled: number[] = [];
  const cancel = vi.fn();
  let cb: (() => void) | undefined;
  const getWindow = vi.fn(() => win);
  const source = createCursorSource({
    getIntervalMs: () => intervalMs,
    getWindow,
    doc: doc as never,
    schedule: (callback, ms) => {
      cb = callback;
      scheduled.push(ms);
      return scheduled.length;
    },
    cancel,
  });
  const collect = () => {
    const seen: Cursor[] = [];
    const off = source.subscribe((p) => seen.push(p));
    return { seen, off };
  };
  return {
    source,
    scheduled,
    cancel,
    getWindow,
    collect,
    /** Runs the pending timer callback, as if it fired. */
    poll: async (): Promise<void> => {
      const fn = cb;
      cb = undefined;
      fn?.();
      await flush();
    },
  };
}

describe("createCursorSource — Tauri poll", () => {
  beforeEach(() => {
    (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
  });
  afterEach(() => {
    delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it("two subscribers share one cursor read per tick", async () => {
    const win = fakeWindow();
    const h = harness(win);
    const a = h.collect();
    const b = h.collect();
    expect(h.getWindow).toHaveBeenCalledTimes(1);
    expect(h.scheduled).toEqual([50]);
    await h.poll();
    expect(win.cursorPoint).toHaveBeenCalledTimes(1);
    expect(a.seen).toEqual([{ x: 100, y: 100 }]);
    expect(b.seen).toEqual([{ x: 100, y: 100 }]);
  });

  it("the last unsubscribe stops the reads and removes the window and visibility listeners", async () => {
    const win = fakeWindow();
    const doc = fakeDoc();
    const h = harness(win, doc);
    const a = h.collect();
    const b = h.collect();
    await h.poll();
    a.off();
    expect(h.cancel).not.toHaveBeenCalled();
    b.off();
    await flush();
    expect(h.cancel).toHaveBeenCalledWith(2);
    expect(h.scheduled).toEqual([50, 50]);
    expect(win.unlistenMoved).toHaveBeenCalledTimes(1);
    expect(win.unlistenResized).toHaveBeenCalledTimes(1);
    expect(win.unlistenScaleChanged).toHaveBeenCalledTimes(1);
    expect(doc.removeEventListener).toHaveBeenCalledWith(
      "visibilitychange",
      doc.addEventListener.mock.calls[0][1],
    );
  });

  it("a last unsubscribe before a window listen resolves still releases it once it does", async () => {
    const win = fakeWindow();
    const unlistenMoved = vi.fn();
    let resolveOnMoved: (() => void) | undefined;
    win.onMoved.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveOnMoved = () => resolve(unlistenMoved);
        }),
    );
    const h = harness(win);
    h.collect().off(); // lands before onMoved's promise has resolved
    resolveOnMoved?.();
    await flush();
    expect(unlistenMoved).toHaveBeenCalledTimes(1);
  });

  it("only re-reads the cursor scale and the frame every 8th tick", async () => {
    const win = fakeWindow();
    const h = harness(win);
    h.collect();
    for (let i = 0; i < 8; i++) await h.poll();
    expect(win.cursorPoint).toHaveBeenCalledTimes(8);
    expect(win.cursorPoint.mock.calls.map(([fresh]) => fresh)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(win.frame).toHaveBeenCalledTimes(1);
    await h.poll(); // 9th tick (index 8) ⇒ refresh again
    expect(win.frame).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["move", (w: FakeWin) => w.fireMoved()],
    ["resize", (w: FakeWin) => w.fireResized()],
    ["scale change", (w: FakeWin) => w.fireScaleChanged()],
  ])("a window %s invalidates the cached statics before the next tick", async (_name, fire) => {
    const win = fakeWindow();
    const h = harness(win);
    h.collect();
    await h.poll(); // tick 0 — refreshes
    await h.poll(); // tick 1 — cached
    expect(win.frame).toHaveBeenCalledTimes(1);
    fire(win);
    await h.poll(); // tick 2 — refreshes despite tick % 8 !== 0
    expect(win.frame).toHaveBeenCalledTimes(2);
  });

  // An invalidation landing while a read is in flight leaves that sample unconvertible; a guard
  // that returned before the reschedule would freeze gaze and strand the window click-through.
  it.each([
    ["a cached tick", 1],
    ["a refreshing tick", 0],
  ])("a move landing mid-read on %s skips that sample, and the next tick refreshes and delivers", async (_name, warmTicks) => {
    const win = fakeWindow({ x: 200, y: 300 });
    const h = harness(win);
    const { seen } = h.collect();
    for (let i = 0; i < warmTicks; i++) await h.poll();
    seen.length = 0;
    win.cursorPoint.mockImplementationOnce(async () => {
      win.fireMoved();
      return { x: 200, y: 300 };
    });
    const before = h.scheduled.length;
    await h.poll();
    expect(seen).toEqual([]);
    expect(h.scheduled).toHaveLength(before + 1);

    win.frame.mockClear();
    await h.poll();
    expect(win.frame).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([{ x: 100, y: 100 }]);
  });

  it("setMoving(true) re-reads the window frame every tick, and setMoving(false) restores caching", async () => {
    const win = fakeWindow();
    const h = harness(win);
    h.collect();
    await h.poll(); // tick 0 — refreshes
    h.source.setMoving(true);
    win.frame.mockClear();
    for (let i = 0; i < 4; i++) await h.poll();
    expect(win.frame).toHaveBeenCalledTimes(4);

    h.source.setMoving(false);
    win.frame.mockClear();
    for (let i = 0; i < 3; i++) await h.poll();
    expect(win.frame).toHaveBeenCalledTimes(0);
  });

  it("3 consecutive failures send null to every subscriber once, back off to 1000 ms, and a success restores the cadence", async () => {
    const win = fakeWindow({ x: 200, y: 300 });
    win.cursorPoint.mockRejectedValue(new Error("failed to get cursor position"));
    const h = harness(win);
    const a = h.collect();
    const b = h.collect();
    await h.poll();
    await h.poll();
    expect(a.seen).toEqual([]);
    await h.poll();
    expect(a.seen).toEqual([null]);
    expect(b.seen).toEqual([null]);
    expect(h.scheduled.at(-1)).toBe(1000);
    await h.poll(); // a 4th failure stays backed off without a second null
    expect(a.seen).toEqual([null]);
    expect(h.scheduled.at(-1)).toBe(1000);

    win.cursorPoint.mockResolvedValue({ x: 200, y: 300 });
    await h.poll();
    expect(a.seen).toEqual([null, { x: 100, y: 100 }]);
    expect(h.scheduled.at(-1)).toBe(50);
  });

  it("a hidden document stops the poll and sends null; visible resumes it", async () => {
    const win = fakeWindow();
    const doc = fakeDoc();
    const h = harness(win, doc);
    const { seen } = h.collect();
    await h.poll();
    seen.length = 0;

    doc.visibilityState = "hidden";
    doc.fire();
    expect(seen).toEqual([null]);
    expect(h.cancel).toHaveBeenCalledWith(2);
    win.cursorPoint.mockClear();
    await h.poll(); // a timer that fired before the hide event reads nothing
    expect(win.cursorPoint).not.toHaveBeenCalled();
    const countWhenHidden = h.scheduled.length;

    doc.visibilityState = "visible";
    doc.fire();
    expect(h.scheduled).toHaveLength(countWhenHidden + 1);
    expect(h.scheduled.at(-1)).toBe(50);
  });

  // F1: the null arrives in a microtask, so the caller holds its unsubscribe handle first.
  it.each([
    [
      "the document is hidden",
      async (h: ReturnType<typeof harness>, _win: FakeWin, doc: FakeDoc) => {
        doc.visibilityState = "hidden";
        return h.collect();
      },
      [],
    ],
    [
      "reads keep failing",
      async (h: ReturnType<typeof harness>, win: FakeWin) => {
        const first = h.collect();
        win.cursorPoint.mockRejectedValue(new Error("failed"));
        await h.poll();
        await h.poll();
        await h.poll();
        return first;
      },
      [50, 50, 50, 1000],
    ],
  ])("subscribers joining while %s get null after subscribe returns", async (_name, makeUnavailable, scheduled) => {
    const win = fakeWindow();
    const doc = fakeDoc();
    const h = harness(win, doc);
    const first = await makeUnavailable(h, win, doc);
    const late = h.collect();
    expect(late.seen).toEqual([]);
    await Promise.resolve();
    expect(first.seen).toEqual([null]);
    expect(late.seen).toEqual([null]);
    expect(h.scheduled).toEqual(scheduled);
  });

  it("a read in flight when the last subscriber leaves is never delivered, even after the next generation's refresh", async () => {
    const win = fakeWindow();
    let resolveStale: ((v: { x: number; y: number }) => void) | undefined;
    win.cursorPoint.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStale = resolve;
        }),
    );
    const h = harness(win);
    const first = h.collect();
    void h.poll(); // read A is now pending
    first.off();
    const second = h.collect();
    await h.poll(); // the new generation's refresh completes and delivers
    expect(second.seen).toEqual([{ x: 100, y: 100 }]);
    resolveStale?.({ x: 500, y: 600 }); // read A resolves into the new generation
    await flush();
    expect(first.seen).toEqual([]);
    expect(second.seen).toEqual([{ x: 100, y: 100 }]);
    expect(h.scheduled).toEqual([50, 50, 50]);
  });

  it("a subscriber that throws does not stop delivery to the others", async () => {
    const h = harness(fakeWindow());
    h.source.subscribe(() => {
      throw new Error("boom");
    });
    const { seen } = h.collect();
    await h.poll();
    expect(seen).toEqual([{ x: 100, y: 100 }]);
    expect(h.scheduled).toEqual([50, 50]);
  });
});

// ─── createCursorSource — non-Tauri mousemove ──────────────────────────────────

describe("createCursorSource — non-Tauri mousemove path", () => {
  const orig = (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  beforeEach(() => {
    delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });
  afterEach(() => {
    if (orig === undefined)
      delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    else (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = orig;
  });

  it("forwards mousemove as the cursor and mouseleave as null, and the last unsubscribe removes both listeners", () => {
    const target = new EventTarget();
    const add = vi.spyOn(target, "addEventListener");
    const remove = vi.spyOn(target, "removeEventListener");
    const source = createCursorSource({ getIntervalMs: () => 33, moveTarget: target });
    const seen: Cursor[] = [];
    const off = source.subscribe((p) => seen.push(p));
    target.dispatchEvent(
      Object.assign(new Event("mousemove"), { clientX: 12, clientY: 34 }) as Event,
    );
    target.dispatchEvent(new Event("mouseleave"));
    expect(seen).toEqual([{ x: 12, y: 34 }, null]);
    off();
    expect(remove.mock.calls).toEqual(add.mock.calls);
  });
});
