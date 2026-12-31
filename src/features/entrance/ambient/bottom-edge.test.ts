import { describe, expect, it } from "vitest";
import type { EntranceConfig } from "../../../config/validators/avatar/types";
import type { ScreenRect } from "../../../contract";
import type { ScreenMonitor } from "../../../io/window/geometry/screen-geometry";
import type { MotionChangeEvent, MotionClaim, TickContext } from "../../../renderer";
import {
  type BottomEdgeDeps,
  computeBottomEdgeStaging,
  createBottomEdgeEntrance,
  ENTRANCE_PEEK_ID,
  ENTRANCE_POP_ID,
} from "./bottom-edge";

const config: EntranceConfig = {
  wide_width_ratio: 1,
  wide_height_ratio: 1,
  peek_zoom: 2,
  clip_floor_y: 0,
};

// One 1920 × 1080 pt monitor, its work area ending at 1080 pt.
const monitor: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 25, width: 1920, height: 1055 },
  scaleFactor: 2,
};

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

// A tick listener's context; the fake renderer's own clock is what the entrance reads.
const NO_TICK_CONTEXT = { dt: 0, elapsed: 0, vrm: null } as unknown as TickContext;

function harness(
  opts: {
    normal?: Partial<ScreenRect>;
    holdFrames?: boolean;
    peekDuration?: number | null;
    floorSeamShare?: number;
    missingProbes?: boolean;
  } = {},
) {
  const events: string[] = [];
  let frame: ScreenRect = { x: 400, y: 100, width: 400, height: 600, ...opts.normal };
  const pendingWrites: Array<() => void> = [];
  const ticks = new Set<() => void>();
  const changes = new Set<(event: MotionChangeEvent) => void>();
  const claims = new Map<string, { active: boolean }>();
  let current: string | null = null;
  let playhead: number | null = null;

  const claimFor = (id: string): MotionClaim => {
    const state = { active: true };
    claims.set(id, state);
    return {
      id,
      isActive: () => state.active,
      release: () => {
        if (!state.active) return false;
        state.active = false;
        events.push(`release ${id}`);
        return true;
      },
    };
  };

  const renderer: BottomEdgeDeps["renderer"] = {
    preloadMotion: async (id) => {
      events.push(`preload ${id}`);
    },
    playMotion: (motion) => {
      if (!motion) return null;
      if (current) {
        const previous = current;
        claims.get(previous)!.active = false;
        for (const listener of [...changes])
          listener({ type: "ended", id: previous, reason: "replaced" });
      }
      current = motion.id;
      playhead = 0;
      events.push(`play ${motion.id}`);
      return claimFor(motion.id);
    },
    releaseKeptMotion: () => {
      events.push("releaseKept");
    },
    onTick: (listener) => {
      const tick = (): void => listener(NO_TICK_CONTEXT);
      ticks.add(tick);
      return () => ticks.delete(tick);
    },
    onMotionChange: (listener) => {
      changes.add(listener);
      return () => changes.delete(listener);
    },
    setFloorClipY: (y) => {
      events.push(`floorClip ${y}`);
    },
    setViewWindow: (view) => {
      events.push(view ? `view ${view.x},${view.y},${view.width},${view.height}` : "view null");
    },
    resizeWith: async (framing, resizeWindow) => {
      const view = framing.viewWindow;
      events.push(view ? `view ${view.x},${view.y},${view.width},${view.height}` : "view null");
      if (framing.stageFraming !== undefined) events.push(`framing ${framing.stageFraming}`);
      await resizeWindow();
    },
    setStageFraming: (k) => {
      events.push(`framing ${k}`);
    },
    // The window fit alone would put her feet at 0.95, so the peek view can only stage from the seam probe.
    getFrameFit: (_width, _height, _k) =>
      opts.missingProbes ? null : { feetShare: normalFeetShare, scale: 1 },
    getFloorSeamShare: () => (opts.missingProbes ? null : (opts.floorSeamShare ?? peekFeetShare)),
    setBottomEdgeGrip: (on) => {
      events.push(`bottomEdgeGrip ${on}`);
    },
    getCurrentMotionTime: () => playhead,
    getMotionDuration: (id) =>
      id === ENTRANCE_PEEK_ID ? (opts.peekDuration === undefined ? 2 : opts.peekDuration) : 1,
  };

  const deps: BottomEdgeDeps = {
    screenWindow: () => ({
      frame: async () => ({ ...frame }),
      setFrame: async (rect) => {
        if (opts.holdFrames)
          await new Promise<void>((resolve) => {
            pendingWrites.push(resolve);
          });
        frame = { ...rect };
        events.push(`frame ${rect.x},${rect.y},${rect.width},${rect.height}`);
      },
    }),
    renderer,
    getConfig: () => config,
    refitTo: async (width, height) => {
      events.push(`refit ${width}x${height}`);
    },
    revealStage: () => {
      events.push("reveal");
    },
  };

  return {
    variant: createBottomEdgeEntrance(deps),
    events,
    frame: (): ScreenRect => ({ ...frame }),
    tick: (time: number | null): void => {
      playhead = time;
      for (const listener of [...ticks]) listener();
    },
    end: (id: string, reason: "finished" | "replaced"): void => {
      const state = claims.get(id);
      if (state) state.active = false;
      playhead = null;
      for (const listener of [...changes]) listener({ type: "ended", id, reason });
    },
    releaseFrames: (): void => {
      for (const resolve of pendingWrites.splice(0)) resolve();
    },
  };
}

// Her feet's share of her window's height at this harness's stage framing (1), and her own (0).
const peekFeetShare = 0.9;
const normalFeetShare = 0.95;

describe("computeBottomEdgeStaging", () => {
  it.each([
    {
      name: "a window on a full monitor",
      monitor,
      normal: { x: 400, y: 300, width: 400, height: 600 },
      expected: {
        wideFrame: { x: 0, y: 25, width: 1920, height: 1055 },
        peekViewWindow: { x: -1076, y: -844, width: 3840, height: 2110 },
        popViewWindow: { x: 400, y: 485, width: 400, height: 600 },
        landingFrame: { x: 400, y: 510, width: 400, height: 600 },
      },
    },
    {
      name: "a window hanging off a small monitor",
      monitor: {
        bounds: { x: 0, y: 0, width: 500, height: 400 },
        workArea: { x: 0, y: 0, width: 500, height: 400 },
        scaleFactor: 1,
      },
      normal: { x: -100, y: 50, width: 400, height: 600 },
      expected: {
        wideFrame: { x: 0, y: 0, width: 500, height: 400 },
        peekViewWindow: { x: -250, y: -320, width: 1000, height: 800 },
        popViewWindow: { x: 0, y: -170, width: 400, height: 600 },
        landingFrame: { x: 0, y: -170, width: 400, height: 600 },
      },
    },
    {
      name: "a window near the work area's right edge",
      monitor,
      normal: { x: 1700, y: 400, width: 400, height: 600 },
      expected: {
        wideFrame: { x: 0, y: 25, width: 1920, height: 1055 },
        peekViewWindow: { x: -844, y: -844, width: 3840, height: 2110 },
        popViewWindow: { x: 1520, y: 485, width: 400, height: 600 },
        landingFrame: { x: 1520, y: 510, width: 400, height: 600 },
      },
    },
    {
      name: "a tall portrait monitor capped by width",
      monitor: {
        bounds: { x: 0, y: 0, width: 1080, height: 1920 },
        workArea: { x: 0, y: 0, width: 1080, height: 1920 },
        scaleFactor: 1,
      },
      normal: { x: 340, y: 1200, width: 400, height: 600 },
      expected: {
        wideFrame: { x: 0, y: 0, width: 1080, height: 1920 },
        peekViewWindow: { x: -67, y: -24, width: 1215, height: 2160 },
        popViewWindow: { x: 340, y: 1350, width: 400, height: 600 },
        landingFrame: { x: 340, y: 1350, width: 400, height: 600 },
      },
    },
  ])("stages $name", ({ monitor: target, normal, expected }) => {
    expect(
      computeBottomEdgeStaging({
        normal,
        monitor: target,
        config,
        peekFeetShare,
        normalFeetShare,
      }),
    ).toEqual(expected);
  });

  it("keeps a fractional feet share instead of rounding the seam away", () => {
    const fractional = 0.8733;
    const staging = computeBottomEdgeStaging({
      normal: { x: 400, y: 300, width: 400, height: 600 },
      monitor,
      config,
      peekFeetShare: fractional,
      normalFeetShare,
    });

    // 1055 − 0.8733 × 2110: a sub-pixel seam offset a Math.round would have snapped to whole points.
    expect(staging.peekViewWindow.y).toBe(1055 - fractional * 2110);
    expect(staging.peekViewWindow.y).not.toBe(Math.round(staging.peekViewWindow.y));
  });
});

describe("createBottomEdgeEntrance", () => {
  it("keeps the wide canvas through the pop and unparks to the floor landing frame", async () => {
    const h = harness();
    const playing = h.variant.play(monitor, new AbortController().signal);
    await flush();
    h.tick(0.5);
    await flush();
    h.tick(2);
    await flush();
    h.end(ENTRANCE_POP_ID, "finished");
    await playing;
    expect(h.frame()).toEqual({ x: 400, y: 510, width: 400, height: 600 });
    expect(h.events).toEqual([
      "preload entrance_peek",
      "preload entrance_pop",
      "floorClip 0",
      "frame 0,25,1920,1055",
      "refit 1920x1055",
      "framing 1",
      "view -1076,-844,3840,2110",
      "bottomEdgeGrip true",
      "play entrance_peek",
      "reveal",
      "bottomEdgeGrip false",
      "framing 0",
      "view 400,485,400,600",
      "play entrance_pop",
      "releaseKept",
      "reveal",
      "floorClip null",
      "bottomEdgeGrip false",
      "releaseKept",
      "reveal",
      "view null",
      "framing 0",
      "frame 400,510,400,600",
      "refit 400x600",
    ]);
  });

  it("stages the fallback landing at the 1.2-distance fit when the probes are missing", async () => {
    const h = harness({ missingProbes: true });
    const playing = h.variant.play(monitor, new AbortController().signal);
    await flush();
    h.tick(0.5);
    await flush();
    h.tick(2);
    await flush();
    h.end(ENTRANCE_POP_ID, "finished");
    await playing;
    // 11/12 of her 600 pt window puts her feet 550 pt above the 1080 pt floor.
    expect(h.frame()).toEqual({ x: 400, y: 530, width: 400, height: 600 });
    const peekView = h.events.find((e) => e.startsWith("view "))!;
    expect(Number(peekView.split(",")[1])).toBeCloseTo(-879.1667, 4);
  });

  it("restores her saved frame and clears the stage when aborted mid-peek", async () => {
    const h = harness();
    const controller = new AbortController();
    const playing = h.variant.play(monitor, controller.signal);
    await flush();
    h.tick(0.5);
    await flush();
    controller.abort();
    await playing;
    expect(h.frame()).toEqual({ x: 400, y: 100, width: 400, height: 600 });
    expect(h.events).toEqual([
      "preload entrance_peek",
      "preload entrance_pop",
      "floorClip 0",
      "frame 0,25,1920,1055",
      "refit 1920x1055",
      "framing 1",
      "view -1076,-844,3840,2110",
      "bottomEdgeGrip true",
      "play entrance_peek",
      "reveal",
      "floorClip null",
      "bottomEdgeGrip false",
      "releaseKept",
      "release entrance_peek",
      "reveal",
      "view null",
      "framing 0",
      "frame 400,100,400,600",
    ]);
  });

  it("restores her frame after the write already in flight lands", async () => {
    const h = harness({ holdFrames: true });
    const controller = new AbortController();
    const playing = h.variant.play(monitor, controller.signal);
    await flush();
    controller.abort();
    await flush();
    h.releaseFrames();
    await flush();
    h.releaseFrames();
    await playing;
    expect(h.events).toEqual([
      "preload entrance_peek",
      "preload entrance_pop",
      "floorClip 0",
      "frame 0,25,1920,1055",
      "floorClip null",
      "bottomEdgeGrip false",
      "releaseKept",
      "reveal",
      "view null",
      "framing 0",
      "frame 400,100,400,600",
    ]);
  });

  it("stops when the peek is replaced before it finishes", async () => {
    const h = harness();
    const playing = h.variant.play(monitor, new AbortController().signal);
    await flush();
    h.end(ENTRANCE_PEEK_ID, "replaced");
    await playing;
    expect(h.events).toEqual([
      "preload entrance_peek",
      "preload entrance_pop",
      "floorClip 0",
      "frame 0,25,1920,1055",
      "refit 1920x1055",
      "framing 1",
      "view -1076,-844,3840,2110",
      "bottomEdgeGrip true",
      "play entrance_peek",
      "floorClip null",
      "bottomEdgeGrip false",
      "releaseKept",
      "reveal",
      "view null",
      "framing 0",
      "frame 400,100,400,600",
      "refit 400x600",
    ]);
  });

  it("recovers cleanly when the peek duration is missing", async () => {
    const h = harness({ peekDuration: null });
    const playing = h.variant.play(monitor, new AbortController().signal);
    await flush();
    h.tick(0.5);
    await flush();
    h.end(ENTRANCE_POP_ID, "finished");
    await playing;
    expect(h.frame()).toEqual({ x: 400, y: 510, width: 400, height: 600 });
    expect(h.events).toContain("play entrance_pop");
  });

  it("waits for the pop clip's ended event rather than ending on a tick", async () => {
    const h = harness();
    let settled = false;
    const playing = h.variant.play(monitor, new AbortController().signal).then(() => {
      settled = true;
    });
    await flush();
    h.tick(2);
    await flush();
    h.tick(5);
    await flush();
    expect(settled).toBe(false);
    expect(h.events).not.toContain("release entrance_pop");
    h.end(ENTRANCE_POP_ID, "finished");
    await playing;
    expect(settled).toBe(true);
  });
});
