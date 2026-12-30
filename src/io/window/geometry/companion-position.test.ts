/**
 * companion-position.test.ts — the placement rule on its own: keep a stored position, otherwise
 * sit to the right of the pet window's top edge, and in both cases stay inside the work area of
 * the monitor holding the candidate point or the pet window.
 */

import { describe, expect, it, vi } from "vitest";
import { initialCompanionPosition, resolveCompanionPosition } from "./companion-position";
import type { ScreenMonitor } from "./screen-geometry";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async () => ({
    outer: { x: 400, y: 300, width: 600, height: 600 },
    content: { x: 400, y: 300, width: 600, height: 600 },
  }),
}));

vi.mock("@tauri-apps/api/window", async (importOriginal) => {
  const monitor = {
    name: "one",
    scaleFactor: 1,
    position: { x: 0, y: 0 },
    size: { width: 1440, height: 900 },
    workArea: { position: { x: 0, y: 25 }, size: { width: 1440, height: 875 } },
  };
  return {
    ...(await importOriginal<typeof import("@tauri-apps/api/window")>()),
    availableMonitors: async () => [monitor],
    primaryMonitor: async () => monitor,
    getCurrentWindow: () => ({
      label: "main",
      scaleFactor: async () => 1,
      outerPosition: async () => ({ x: 400, y: 300 }),
      outerSize: async () => ({ width: 600, height: 600 }),
    }),
  };
});

/** One 1440×900 monitor in screen points, its work area 25 points below the top. */
const MONITOR: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1440, height: 900 },
  workArea: { x: 0, y: 25, width: 1440, height: 875 },
  scaleFactor: 1,
};

/** The measured three-monitor layout in screen points. */
const BUILTIN: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1728, height: 1117 },
  workArea: { x: 0, y: 0, width: 1728, height: 1117 },
  scaleFactor: 2,
};
const UPPER_RIGHT: ScreenMonitor = {
  bounds: { x: 878, y: -1080, width: 1920, height: 1080 },
  workArea: { x: 878, y: -1080, width: 1920, height: 1080 },
  scaleFactor: 1,
};
const UPPER_LEFT: ScreenMonitor = {
  bounds: { x: -1042, y: -1080, width: 1920, height: 1080 },
  workArea: { x: -1042, y: -1080, width: 1920, height: 1080 },
  scaleFactor: 1,
};

/** The column box every companion window keeps on screen, screen points. */
const SIZE = { width: 340, height: 44 };

function place(overrides: {
  stored?: { screenX: number | null; screenY: number | null };
  pet?: { x: number; y: number; width: number; height: number };
  monitors?: ScreenMonitor[];
  size?: { width: number; height: number };
}) {
  return initialCompanionPosition({
    stored: overrides.stored ?? { screenX: null, screenY: null },
    pet: overrides.pet ?? { x: 400, y: 300, width: 300, height: 460 },
    monitors: overrides.monitors ?? [MONITOR],
    size: overrides.size ?? SIZE,
  });
}

describe("initialCompanionPosition", () => {
  it("keeps a stored position that already sits inside the work area", () => {
    expect(place({ stored: { screenX: 900, screenY: 500 } })).toEqual({ x: 900, y: 500 });
  });

  it("clamps a stored position that fell outside the work area", () => {
    expect(place({ stored: { screenX: -200, screenY: 5 } })).toEqual({ x: 0, y: 25 });
    expect(place({ stored: { screenX: 5000, screenY: 5000 } })).toEqual({
      x: 1100,
      y: 856,
    });
  });

  it("sits to the right of the pet window's top edge with no stored position", () => {
    expect(place({ pet: { x: 400, y: 300, width: 300, height: 460 } })).toEqual({
      x: 712,
      y: 300,
    });
  });

  it("clamps back to the right edge when the pet window sits near it", () => {
    expect(place({ pet: { x: 1300, y: 300, width: 120, height: 460 } })).toEqual({
      x: 1100,
      y: 300,
    });
  });

  it("places beside the pet on a 2x monitor", () => {
    const retina: ScreenMonitor = {
      bounds: { x: 0, y: 0, width: 1440, height: 900 },
      workArea: { x: 0, y: 25, width: 1440, height: 875 },
      scaleFactor: 2,
    };
    expect(
      place({
        pet: { x: 400, y: 300, width: 300, height: 460 },
        monitors: [retina],
      }),
    ).toEqual({ x: 712, y: 300 });
  });

  // A window the user parked on a second display must be clamped there.
  it("clamps a stored position against the monitor it sits on", () => {
    const second: ScreenMonitor = {
      bounds: { x: 1440, y: 0, width: 1000, height: 800 },
      workArea: { x: 1440, y: 0, width: 1000, height: 800 },
      scaleFactor: 1,
    };
    expect(place({ stored: { screenX: 2400, screenY: 780 }, monitors: [MONITOR, second] })).toEqual(
      {
        x: 2100,
        y: 756,
      },
    );
  });

  it("keeps the raw position when no monitor holds the pet window", () => {
    expect(place({ stored: { screenX: -900, screenY: -900 }, monitors: [] })).toEqual({
      x: -900,
      y: -900,
    });
  });

  it("keeps a stored point on the 1x monitor it last sat on", () => {
    expect(
      place({
        stored: { screenX: 1500, screenY: -600 },
        pet: { x: 600, y: 300, width: 400, height: 600 },
        monitors: [BUILTIN, UPPER_RIGHT, UPPER_LEFT],
        size: { width: 400, height: 44 },
      }),
    ).toEqual({ x: 1500, y: -600 });
  });

  it("clamps a stored point against the 1x monitor holding it", () => {
    expect(
      place({
        stored: { screenX: 2700, screenY: -600 },
        pet: { x: 600, y: 300, width: 400, height: 600 },
        monitors: [BUILTIN, UPPER_RIGHT, UPPER_LEFT],
        size: { width: 400, height: 44 },
      }),
    ).toEqual({ x: 2398, y: -600 });
  });
});

describe("resolveCompanionPosition", () => {
  it("opens beside her body box when a footprint is given", async () => {
    const footprint = async () => ({
      feet: { x: 500, y: 600 },
      box: { x: 260, y: 180, width: 400, height: 420 },
      seat: { x: 500, y: 500 },
    });

    expect(await resolveCompanionPosition({ screenX: null, screenY: null }, footprint)).toEqual({
      x: 672,
      y: 300,
    });
  });
});
