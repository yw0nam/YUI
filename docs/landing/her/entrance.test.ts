// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScreenRect } from "../../../src/contract";
import type { BottomEdgeDeps } from "../../../src/features/entrance";
import type { MotionChangeEvent } from "../../../src/renderer";
import { type Box, createBox } from "./box";
import { type EnterDeps, enter, watchFeetDown } from "./entrance";

const PAGE: ScreenRect = { x: 0, y: 0, width: 1440, height: 900 };
const INITIAL: ScreenRect = { x: 500, y: 100, width: 400, height: 600 };
const FEET_SHARE = 0.9;
const SEAM_SHARE = 0.92;

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function harness(opts: { reducedMotion?: boolean } = {}) {
  const events: string[] = [];
  const rafs: Array<() => void> = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    rafs.push(() => cb(0));
    return rafs.length;
  });
  const element = document.createElement("div");
  document.body.appendChild(element);
  const real = createBox(element, INITIAL);
  const box: Box = {
    frame: () => real.frame(),
    moveTo: (x, y) => {
      const pending = real.moveTo(x, y);
      events.push(`move ${x},${y}`);
      return pending;
    },
    setFrame: (rect) => {
      const pending = real.setFrame(rect);
      events.push(`box ${rect.x},${rect.y},${rect.width},${rect.height}`);
      return pending;
    },
    rect: () => real.rect(),
    canvas: () => real.canvas(),
    park: (area, renderer) => real.park(area, renderer),
    unpark: () => real.unpark(),
  };

  const claims = new Map<string, { active: boolean }>();
  const changes = new Set<(event: MotionChangeEvent) => void>();
  const ticks = new Set<() => void>();
  let current: string | null = null;
  let playhead: number | null = null;
  const renderer: BottomEdgeDeps["renderer"] = {
    preloadMotion: async () => {},
    playMotion: (signal) => {
      if (!signal) return null;
      if (current) {
        const previous = claims.get(current);
        if (previous) previous.active = false;
        for (const listener of [...changes]) {
          listener({ type: "ended", id: current, reason: "replaced" });
        }
      }
      current = signal.id;
      playhead = 0;
      events.push(`play ${signal.id}`);
      const state = { active: true };
      claims.set(signal.id, state);
      return {
        id: signal.id,
        isActive: () => state.active,
        release: () => {
          if (!state.active) return false;
          state.active = false;
          return true;
        },
      };
    },
    releaseKeptMotion: () => {},
    onTick: (listener) => {
      const tick = (): void => listener({ dt: 0, elapsed: 0, vrm: null as never });
      ticks.add(tick);
      return () => {
        ticks.delete(tick);
      };
    },
    onMotionChange: (listener) => {
      changes.add(listener);
      return () => {
        changes.delete(listener);
      };
    },
    setFloorClipY: () => {},
    setViewWindow: () => {},
    resizeWith: async (_framing, resizeWindow) => {
      await resizeWindow();
    },
    setStageFraming: () => {},
    getFrameFit: () => ({ feetShare: FEET_SHARE, scale: 1 }),
    getFloorSeamShare: () => SEAM_SHARE,
    setBottomEdgeGrip: () => {},
    getCurrentMotionTime: () => playhead,
    getMotionDuration: (id) => (id === "entrance_peek" ? 2 : 1),
  };

  const controller = new AbortController();
  const deps: EnterDeps = {
    box,
    renderer,
    page: () => ({ ...PAGE }),
    reducedMotion: () => opts.reducedMotion ?? false,
    signal: controller.signal,
  };

  return {
    deps,
    events,
    box,
    element,
    runFrame(): void {
      rafs.shift()?.();
    },
    tickAt(time: number): void {
      playhead = time;
      for (const listener of [...ticks]) listener();
    },
    end(id: string): void {
      const state = claims.get(id);
      if (state) state.active = false;
      playhead = null;
      for (const listener of [...changes]) listener({ type: "ended", id, reason: "finished" });
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("enter", () => {
  it("widens the box to the page, plays the peek then the pop, and leaves her box on the floor", async () => {
    const h = harness();
    const done = enter(h.deps);
    await flush();
    h.runFrame();
    await flush();
    h.runFrame();
    await flush();

    h.tickAt(2);
    await flush();
    h.end("entrance_pop");
    await flush();
    h.runFrame();
    await flush();
    h.runFrame();
    await flush();
    await done;

    expect(h.events).toEqual([
      "box 0,0,1440,900",
      "play entrance_peek",
      "play entrance_pop",
      "box 500,360,400,600",
    ]);
    expect(h.box.rect()).toEqual({ x: 500, y: 360, width: 400, height: 600 });
    expect(h.element.style.transform).toBe("translate(500px, 360px)");
  });

  /** The Entrance's watch while the peek clip plays, with the times the terminal went down. */
  function watchPeek(h: ReturnType<typeof harness>) {
    let slips = 0;
    let end = () => {};
    const done = new Promise<void>((resolve) => {
      end = resolve;
    });
    const landed = watchFeetDown({
      renderer: {
        onTick: h.deps.renderer.onTick,
        getCurrentMotionTime: h.deps.renderer.getCurrentMotionTime,
        getCurrentMotion: () => ({
          id: "entrance_peek",
          vrma_path: "",
          kind: "reactive" as const,
          transient: false,
        }),
      },
      done,
      onReveal: () => {},
      onEnd: () => {},
      onSlip: () => slips++,
    });
    return { slips: () => slips, end, landed };
  }

  it("takes the terminal down when the Entrance is cut before she slips down", async () => {
    const h = harness();
    const watch = watchPeek(h);
    h.tickAt(2);
    expect(watch.slips()).toBe(0);

    watch.end();
    await watch.landed;

    expect(watch.slips()).toBe(1);
  });

  it("takes the terminal down once, as she slips down, and not again at the end", async () => {
    const h = harness();
    const watch = watchPeek(h);

    h.tickAt(0.5);
    expect(watch.slips()).toBe(0);
    h.tickAt(4.76);
    expect(watch.slips()).toBe(0);
    h.tickAt(4.77);
    expect(watch.slips()).toBe(1);
    h.tickAt(5);
    expect(watch.slips()).toBe(1);

    watch.end();
    await watch.landed;
    expect(watch.slips()).toBe(1);
  });

  it("under reduced motion she stands on the floor and the terminal goes at once", async () => {
    const h = harness({ reducedMotion: true });
    const watch = watchPeek(h);
    void enter(h.deps).then(watch.end);
    await watch.landed;

    expect(watch.slips()).toBe(1);
    expect(h.events).toEqual(["box 500,360,400,600"]);
  });

  it("stands her on the floor at once without playing a motion under reduced motion", async () => {
    const h = harness({ reducedMotion: true });
    const done = enter(h.deps);

    expect(h.box.rect()).toEqual({ x: 500, y: 360, width: 400, height: 600 });
    expect(h.element.style.transform).toBe("translate(500px, 360px)");
    await done;

    expect(h.events).toEqual(["box 500,360,400,600"]);
  });
});
