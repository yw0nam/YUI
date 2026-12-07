import { describe, expect, it } from "vitest";
import { avatarFixture } from "../../../config/load-test-helpers";
import type { StageSpot } from "../../../io/bridge/settings-bridge";
import type { ScreenMonitor } from "../../../io/window/geometry/screen-geometry";
import { createTravelFrame, type FrameWindow } from "../../../io/window/geometry/travel-frame";
import { createSettingsVisit } from "./settings-visit";

// The owner's displays, logical: the built-in at scale 2 under two scale-1 externals.
const logicalMonitors = [
  { x: 0, y: 0, width: 1728, height: 1117, top: 33, scale: 2 },
  { x: 878, y: -1080, width: 1920, height: 1080, top: -1080, scale: 1 },
  { x: -1042, y: -1080, width: 1920, height: 1080, top: -1080, scale: 1 },
];
// The same layout in screen points, each work area starting below its menu bar.
const monitors: ScreenMonitor[] = [
  {
    bounds: { x: 0, y: 0, width: 1728, height: 1117 },
    workArea: { x: 0, y: 33, width: 1728, height: 1084 },
    scaleFactor: 2,
  },
  {
    bounds: { x: 878, y: -1080, width: 1920, height: 1080 },
    workArea: { x: 878, y: -1080, width: 1920, height: 1080 },
    scaleFactor: 1,
  },
  {
    bounds: { x: -1042, y: -1080, width: 1920, height: 1080 },
    workArea: { x: -1042, y: -1080, width: 1920, height: 1080 },
    scaleFactor: 1,
  },
];
// The travel frame reads physical px, so it gets the same layout at each monitor's scale.
const travelMonitors = logicalMonitors.map((m) => ({
  position: { x: m.x * m.scale, y: m.y * m.scale },
  size: { width: m.width * m.scale, height: m.height * m.scale },
  workArea: {
    position: { x: m.x * m.scale, y: m.top * m.scale },
    size: { width: m.width * m.scale, height: (m.y + m.height - m.top) * m.scale },
  },
  scaleFactor: m.scale,
}));
// Main's settings window on external B, outer (-662, -965), a 32 pt title bar: the stage spot's top is -933.
const stageSpot: StageSpot = { x: -662, y: -933, width: 400, height: 600, scale: 1 };
// Her feet 257 pt down her 200 × 300 window, 514 down the 400 × 600 stage spot.
const FEET = 257;

/** A macOS window: a logical frame whose reads are in the px of the screen it overlaps most. */
function macWindow(frame: { x: number; y: number; width: number; height: number }) {
  const scale = (): number => {
    let best = logicalMonitors[0]!;
    let most = -1;
    for (const m of logicalMonitors) {
      const w = Math.min(frame.x + frame.width, m.x + m.width) - Math.max(frame.x, m.x);
      const h = Math.min(frame.y + frame.height, m.y + m.height) - Math.max(frame.y, m.y);
      const area = Math.max(0, w) * Math.max(0, h);
      if (area > most) {
        most = area;
        best = m;
      }
    }
    return best.scale;
  };
  const win: FrameWindow = {
    outerPosition: async () => ({ x: frame.x * scale(), y: frame.y * scale() }),
    outerSize: async () => ({ width: frame.width * scale(), height: frame.height * scale() }),
    scaleFactor: async () => scale(),
    frame: async () => ({ ...frame }),
    setPositionLogical: async (x, y) => {
      Object.assign(frame, { x, y });
    },
    moveTo: async (x, y) => {
      Object.assign(frame, { x, y });
    },
    setFrameLogical: async (x, y, width, height) => {
      Object.assign(frame, { x, y, width, height });
    },
    setFrame: async (rect) => {
      Object.assign(frame, rect);
    },
  };
  return { frame, win };
}

function cycle(at = { x: -48, y: 860 }) {
  const { frame, win } = macWindow({ ...at, width: 200, height: 300 });
  const ticks = new Set<(ctx: { dt: number }) => void>();
  /** Travel frames widened, her canvas's vanish, land and appear, and her drop home, in order. */
  const events: string[] = [];
  const travel = createTravelFrame({
    frame: win,
    renderer: { setViewWindow: () => {} },
    listMonitors: async () => travelMonitors,
    setKeepOnScreenPaused: () => {},
  });
  const items = new Map<string, string>();
  const settingsVisit = createSettingsVisit({
    settingsLabel: "settings",
    storage: {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => void items.set(key, value),
      removeItem: (key) => void items.delete(key),
    },
    isBusy: () => false,
    peek: { active: () => false, exit: async () => {} },
    locomotion: {
      hold: () => {},
      abortTravel: () => travel.abort(),
      widen: async (end) => {
        events.push("widen");
        return travel.begin(end, [], { width: end.width, height: end.height });
      },
      release: () => {},
      drop: async () => {
        events.push("drop");
      },
      isTravelling: () => travel.current() !== null,
      frame: { frameWindow: () => win, listMonitors: async () => monitors },
    },
    renderer: {
      onTick: (fn) => {
        const cb = fn as (ctx: { dt: number }) => void;
        ticks.add(cb);
        return () => ticks.delete(cb);
      },
      playMotion: () => {},
      getCurrentMotion: () => null,
      getCurrentMotionTime: () => null,
      setPeekTarget: () => true,
      setMotionMirror: () => {},
      getPerchProbe: () => null,
      getCharacterAnchor: () => ({ x: 100, y: (FEET * frame.height) / 300 }),
      getFrameFit: (_width, height) => ({ feetShare: FEET / 300, scale: height / frame.height }),
      setStageFraming: () => {},
      vanish: async () => {
        events.push("vanish");
      },
      land: async (origin) => {
        events.push(`land ${JSON.stringify(origin)}`);
      },
      appear: async () => {
        events.push("appear");
      },
    },
    hitTest: { setMoving: () => {} },
    dock: { attach: async () => true, detach: async () => {} },
    refitTo: async () => {},
    reducedMotion: () => false,
    stage: () => avatarFixture().stage,
    lastEmotion: () => "neutral",
    random: () => 0,
    getMotionKind: () => undefined,
  });
  /** Ticks 16 ms frames until `step` settles, however she travels. */
  const walk = async (step: Promise<void>) => {
    let settled = false;
    const settle = () => {
      settled = true;
    };
    step.then(settle, settle);
    while (!settled) {
      for (const cb of [...ticks]) cb({ dt: 0.016 });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await step;
  };
  return { frame, settingsVisit, walk, events };
}

describe("Settings visit across monitors of different scale", () => {
  it("docks on the built-in's own stage and goes home there, the same-monitor path", async () => {
    const { frame, settingsVisit, walk } = cycle();
    const builtInSpot: StageSpot = { x: 400, y: 120, width: 400, height: 600, scale: 2 };

    await walk(settingsVisit.onStage(builtInSpot));
    const docked = `${frame.x},${frame.y} ${frame.width}x${frame.height}`;
    await walk(settingsVisit.onStage(null));

    expect([docked, `${frame.x},${frame.y} ${frame.width}x${frame.height}`]).toEqual([
      "400,206 400x600",
      "-48,860 200x300",
    ]);
  });

  it("docks at the stage spot's size, goes home, docks again and goes home again at her own size and spot", async () => {
    const { frame, settingsVisit, walk } = cycle();
    const frames: string[] = [];
    const note = () => frames.push(`${frame.x},${frame.y} ${frame.width}x${frame.height}`);

    await walk(settingsVisit.onStage(stageSpot));
    note();
    await walk(settingsVisit.onStage(null));
    note();
    await walk(settingsVisit.onStage(stageSpot));
    note();
    await walk(settingsVisit.onStage(null));
    note();

    expect(frames).toEqual([
      "-662,-847 400x600",
      "-48,860 200x300",
      "-662,-847 400x600",
      "-48,860 200x300",
    ]);
  });

  it("vanishes and lands on another monitor's stage under 1200 pt away", async () => {
    // From the built-in's top edge onto a stage on external A, about 500 pt away.
    const { frame, settingsVisit, walk, events } = cycle({ x: 900, y: 100 });
    const aSpot: StageSpot = { x: 1000, y: -700, width: 400, height: 600, scale: 1 };

    await walk(settingsVisit.onStage(aSpot));

    expect(events).toEqual(["vanish", `land {"x":100,"y":${FEET * 2}}`]);
    expect(`${frame.x},${frame.y} ${frame.width}x${frame.height}`).toBe("1000,-614 400x600");
  });

  it("goes home across monitors by vanishing, landing at her spot, then dropping", async () => {
    const { frame, settingsVisit, walk, events } = cycle();
    await walk(settingsVisit.onStage(stageSpot));
    events.length = 0;

    await walk(settingsVisit.onStage(null));

    expect(events).toEqual(["vanish", `land {"x":100,"y":${FEET}}`, "drop"]);
    expect(`${frame.x},${frame.y}`).toBe("-48,860");
  });
});
