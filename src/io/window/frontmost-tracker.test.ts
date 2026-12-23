import { describe, expect, it } from "vitest";
import { createFrontmostTracker } from "./frontmost-tracker";
import type { OsEventPayload } from "./tauri-listen";

function tick(
  ts: number,
  frontmost?: { app?: string | null; title?: string | null },
): OsEventPayload {
  return {
    event_name: "os_idle_tick",
    ts,
    data: {
      os_idle_ms: 0,
      ...(frontmost?.app !== undefined ? { frontmost_app: frontmost.app } : {}),
      ...(frontmost?.title !== undefined ? { frontmost_title: frontmost.title } : {}),
    },
  };
}

describe("frontmost tracker", () => {
  it("returns undefined before any sample arrives", () => {
    const tracker = createFrontmostTracker();
    expect(tracker.get()).toBeUndefined();
  });

  it("captures the first sample with since = tick ts", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "contract.md" }));
    expect(tracker.get()).toEqual({ app: "Cursor", window_title: "contract.md", since: 1_000 });
  });

  it("keeps since stable across unchanged polls", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "contract.md" }));
    tracker.onTick(tick(6_000, { app: "Cursor", title: "contract.md" }));
    expect(tracker.get()?.since).toBe(1_000);
  });

  it("advances since on an app change", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "contract.md" }));
    tracker.onTick(tick(6_000, { app: "Chrome", title: "contract.md" }));
    expect(tracker.get()).toEqual({ app: "Chrome", window_title: "contract.md", since: 6_000 });
  });

  it("advances since on a title change within the same app", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "a.ts" }));
    tracker.onTick(tick(6_000, { app: "Cursor", title: "b.ts" }));
    expect(tracker.get()?.since).toBe(6_000);
  });

  it("omits absent fields rather than carrying null", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: null }));
    expect(tracker.get()).toEqual({ app: "Cursor", since: 1_000 });
  });

  it("clears the sample when a tick carries no frontmost fields", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "a.ts" }));
    tracker.onTick(tick(6_000));
    expect(tracker.get()).toBeUndefined();
  });

  it("ignores any other os_event so the sample survives a lock event", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "a.ts" }));
    tracker.onTick({ event_name: "os_screen_lock", ts: 6_000, data: {} });
    expect(tracker.get()).toEqual({ app: "Cursor", window_title: "a.ts", since: 1_000 });
  });

  it("restores the original since when the same context returns after a transient clear", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "a.ts" }));
    tracker.onTick(tick(6_000));
    tracker.onTick(tick(11_000, { app: "Cursor", title: "a.ts" }));
    expect(tracker.get()).toEqual({ app: "Cursor", window_title: "a.ts", since: 1_000 });
  });

  it("stamps a fresh since when a different context follows a clear", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "a.ts" }));
    tracker.onTick(tick(6_000));
    tracker.onTick(tick(11_000, { app: "Chrome", title: "docs" }));
    expect(tracker.get()).toEqual({ app: "Chrome", window_title: "docs", since: 11_000 });
  });

  it("restores the original since when the same context returns within the grace window", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "a.ts" }));
    tracker.onTick(tick(6_000));
    tracker.onTick(tick(6_000 + 4 * 60_000, { app: "Cursor", title: "a.ts" }));
    expect(tracker.get()).toEqual({ app: "Cursor", window_title: "a.ts", since: 1_000 });
  });

  it("stamps a fresh since when the same context returns after the grace window elapses", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "a.ts" }));
    tracker.onTick(tick(6_000));
    const returnTs = 6_000 + 6 * 60_000;
    tracker.onTick(tick(returnTs, { app: "Cursor", title: "a.ts" }));
    expect(tracker.get()).toEqual({ app: "Cursor", window_title: "a.ts", since: returnTs });
  });

  it("stamps a fresh since when A returns after B replaced it across two clears", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "a.ts" }));
    tracker.onTick(tick(6_000));
    tracker.onTick(tick(11_000, { app: "Chrome", title: "docs" }));
    tracker.onTick(tick(16_000));
    tracker.onTick(tick(21_000, { app: "Cursor", title: "a.ts" }));
    expect(tracker.get()).toEqual({ app: "Cursor", window_title: "a.ts", since: 21_000 });
  });

  it("stamps a fresh since when a sustained absence sends repeated clear ticks", () => {
    // The watcher polls every ~5s, so a real absence produces many consecutive clear
    // ticks, not one. clearedAt must stamp on the FIRST clear tick, not every one.
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "a.ts" }));
    tracker.onTick(tick(6_000)); // clear begins
    tracker.onTick(tick(6_000 + 299_000)); // still clear, well within grace of the FIRST clear tick
    const returnTs = 6_000 + 299_000 + 10_000; // >5min past the first clear tick
    tracker.onTick(tick(returnTs, { app: "Cursor", title: "a.ts" }));
    expect(tracker.get()).toEqual({ app: "Cursor", window_title: "a.ts", since: returnTs });
  });
});

function tickWithFullscreen(ts: number, fullscreen: boolean | null | undefined): OsEventPayload {
  return {
    event_name: "os_idle_tick",
    ts,
    data: {
      os_idle_ms: 0,
      frontmost_app: "Game",
      frontmost_title: "Game",
      ...(fullscreen !== undefined ? { fullscreen } : {}),
    },
  };
}

function presentationEvent(ts: number, presenting: boolean | null): OsEventPayload {
  return {
    event_name: "os_presentation_mode",
    ts,
    data: { presenting },
  };
}

describe("frontmost tracker — fullscreen and presentation", () => {
  it("starts not fullscreen and not presenting", () => {
    const tracker = createFrontmostTracker();
    expect(tracker.isFullscreen()).toBe(false);
    expect(tracker.isPresenting()).toBe(false);
  });

  it("tracks fullscreen from os_idle_tick booleans", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tickWithFullscreen(1_000, true));
    expect(tracker.isFullscreen()).toBe(true);
    expect(tracker.get()).toEqual({ app: "Game", window_title: "Game", since: 1_000 });
    tracker.onTick(tickWithFullscreen(6_000, false));
    expect(tracker.isFullscreen()).toBe(false);
    tracker.onTick(tickWithFullscreen(11_000, true));
    expect(tracker.isFullscreen()).toBe(true);
  });

  it("clears fullscreen when a tick omits or nulls the flag", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tickWithFullscreen(1_000, true));
    expect(tracker.isFullscreen()).toBe(true);
    tracker.onTick(tickWithFullscreen(6_000, null));
    expect(tracker.isFullscreen()).toBe(false);
    tracker.onTick(tickWithFullscreen(11_000, true));
    expect(tracker.isFullscreen()).toBe(true);
    tracker.onTick(tickWithFullscreen(16_000, undefined));
    expect(tracker.isFullscreen()).toBe(false);
  });

  it("tracks presenting from os_presentation_mode without disturbing the frontmost sample", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "a.ts" }));
    tracker.onTick(presentationEvent(6_000, true));
    expect(tracker.isPresenting()).toBe(true);
    expect(tracker.get()).toEqual({ app: "Cursor", window_title: "a.ts", since: 1_000 });
    tracker.onTick(presentationEvent(11_000, null));
    expect(tracker.isPresenting()).toBe(true);
    tracker.onTick({
      event_name: "os_idle_tick",
      ts: 12_000,
      data: { os_idle_ms: 0, presenting: false },
    });
    expect(tracker.isPresenting()).toBe(true);
    tracker.onTick(presentationEvent(16_000, false));
    expect(tracker.isPresenting()).toBe(false);
  });

  it("still names the app last in front while no foreign window is", () => {
    const tracker = createFrontmostTracker();
    tracker.onTick(tick(1_000, { app: "Cursor", title: "a.ts" }));
    tracker.onTick(tick(6_000));
    expect([tracker.get(), tracker.lastApp()]).toEqual([undefined, "Cursor"]);
  });
});
