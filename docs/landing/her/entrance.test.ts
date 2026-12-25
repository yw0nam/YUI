// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScreenRect } from "../../../src/contract";
import type { BottomEdgeDeps } from "../../../src/features/entrance";
import type { MotionChangeEvent } from "../../../src/renderer";
import { type Box, createBox } from "./box";
import { type EnterDeps, enter } from "./entrance";

const PAGE: ScreenRect = { x: 0, y: 0, width: 1440, height: 900 };
const INITIAL: ScreenRect = { x: 500, y: 100, width: 400, height: 600 };
const FEET_SHARE = 0.9;
const SEAM_SHARE = 0.92;

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function harness(opts: { reducedMotion?: boolean } = {}) {
  const events: string[] = [];
  const rafs: Array<() => void> = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    rafs.push(() => {
      events.push("raf");
      cb(0);
    });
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
  };

  const claims = new Map<string, { active: boolean }>();
  const changes = new Set<(event: MotionChangeEvent) => void>();
  const ticks = new Set<() => void>();
  let current: string | null = null;
  let playhead: number | null = null;
  const renderer: BottomEdgeDeps["renderer"] = {
    preloadMotion: async (id) => {
      events.push(`preload ${id}`);
    },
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
          events.push(`release ${signal.id}`);
          return true;
        },
      };
    },
    releaseKeptMotion: () => {
      events.push("releaseKept");
    },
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
    setFloorClipY: (y) => {
      events.push(`floorClip ${y}`);
    },
    setViewWindow: (view) => {
      events.push(view ? `view ${view.x},${view.y},${view.width},${view.height}` : "view null");
    },
    setStageFraming: (k) => {
      events.push(`framing ${k}`);
    },
    getFrameFit: () => ({ feetShare: FEET_SHARE, scale: 1 }),
    getFloorSeamShare: () => SEAM_SHARE,
    setBottomEdgeGrip: (on) => {
      events.push(`bottomEdgeGrip ${on}`);
    },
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
      "preload entrance_peek",
      "preload entrance_pop",
      "floorClip 0",
      "box 0,0,1440,900",
      "raf",
      "raf",
      "framing 1",
      "view -720,-756,2880,1800",
      "bottomEdgeGrip true",
      "play entrance_peek",
      "bottomEdgeGrip false",
      "framing 0",
      "view 500,360,400,600",
      "play entrance_pop",
      "releaseKept",
      "floorClip null",
      "bottomEdgeGrip false",
      "releaseKept",
      "box 500,360,400,600",
      "view null",
      "framing 0",
      "raf",
      "raf",
    ]);
    expect(h.box.rect()).toEqual({ x: 500, y: 360, width: 400, height: 600 });
    expect(h.element.style.transform).toBe("translate(500px, 360px)");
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
