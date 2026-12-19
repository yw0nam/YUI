/**
 * screen-geometry.test.ts — the monitor/floor math shared by every window mover, in screen points.
 *
 * Pure geometry: no Tauri, no renderer. The walker, the faller, the climber and the
 * avatar executor all place the window through these functions, so the floor line
 * is defined once.
 */

import { describe, expect, it } from "vitest";
import * as screenGeometry from "./screen-geometry";
import {
  clampToFloorSegments,
  clampToWorkArea,
  descentEdges,
  edgeAtSegmentEnd,
  floorPx,
  floorSegments,
  monitorAtLogical,
  monitorUnderFeet,
  monitorWithFloorAt,
  type ScreenMonitor,
} from "./screen-geometry";

/** Menu bar 25 points tall, no dock. */
const LEFT: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 25, width: 1920, height: 1030 },
  scaleFactor: 1,
};

const RIGHT: ScreenMonitor = {
  bounds: { x: 1920, y: 0, width: 1280, height: 1024 },
  workArea: { x: 1920, y: 0, width: 1280, height: 1000 },
  scaleFactor: 1,
};

describe("monitorAtLogical", () => {
  /** Bounds [2000,3000]×[0,1000], under a 2x backing scale to prove it is not applied. */
  const SCALED: ScreenMonitor = {
    bounds: { x: 2000, y: 0, width: 1000, height: 1000 },
    workArea: { x: 2000, y: 0, width: 1000, height: 1000 },
    scaleFactor: 2,
  };

  it("returns the monitor whose bounds contain the point", () => {
    expect(monitorAtLogical([LEFT, SCALED], 100, 100)).toBe(LEFT);
    expect(monitorAtLogical([LEFT, SCALED], 2500, 500)).toBe(SCALED);
  });

  it("includes the top-left corner and excludes the far edges", () => {
    expect(monitorAtLogical([LEFT], 0, 0)).toBe(LEFT);
    expect(monitorAtLogical([LEFT], 1920, 0)).toBeNull();
    expect(monitorAtLogical([LEFT], 0, 1080)).toBeNull();
  });

  it("returns null for a point on no monitor", () => {
    expect(monitorAtLogical([LEFT, SCALED], -10, 100)).toBeNull();
    expect(monitorAtLogical([], 0, 0)).toBeNull();
  });
});

describe("clampToFloorSegments", () => {
  const SEGMENTS = [
    { left: -992, right: -400 },
    { left: 0, right: 528 },
  ];

  it("leaves x unchanged when it already sits inside a segment", () => {
    expect(clampToFloorSegments(SEGMENTS, -700)).toBe(-700);
    expect(clampToFloorSegments(SEGMENTS, 200)).toBe(200);
  });

  it("clamps to the first segment's left end when left of every segment", () => {
    expect(clampToFloorSegments(SEGMENTS, -2000)).toBe(-992);
  });

  it("clamps to the nearer end when between two segments", () => {
    expect(clampToFloorSegments(SEGMENTS, -350)).toBe(-400);
    expect(clampToFloorSegments(SEGMENTS, -100)).toBe(0);
  });

  it("clamps to the last segment's right end when right of every segment", () => {
    expect(clampToFloorSegments(SEGMENTS, 900)).toBe(528);
  });

  it("leaves x unchanged when there are no segments", () => {
    expect(clampToFloorSegments([], 300)).toBe(300);
  });
});

describe("floorPx", () => {
  it("reports the work-area bottom in screen points", () => {
    expect(floorPx(LEFT)).toBe(1055);
    expect(floorPx(RIGHT)).toBe(1000);
  });

  it("ignores the monitor's backing scale", () => {
    const scaled: ScreenMonitor = { ...LEFT, scaleFactor: 2 };
    expect(floorPx(scaled)).toBe(1055);
  });
});

describe("monitorWithFloorAt", () => {
  it("finds a dockless monitor whose floor line the feet stand on", () => {
    // Work area = bounds: the floor is the bounds bottom, one past the half-open bounds.
    const DOCKLESS: ScreenMonitor = {
      bounds: { x: 0, y: -1000, width: 1920, height: 1000 },
      workArea: { x: 0, y: -1000, width: 1920, height: 1000 },
      scaleFactor: 2,
    };

    expect(monitorWithFloorAt([DOCKLESS], { x: 500, y: 0 }, (below) => Math.abs(below) <= 2)).toBe(
      DOCKLESS,
    );
  });
});

describe("monitorUnderFeet", () => {
  it("finds a dockless floor within tolerance and otherwise checks bounds", () => {
    const DOCKLESS: ScreenMonitor = {
      bounds: { x: 0, y: -1000, width: 1920, height: 1000 },
      workArea: { x: 0, y: -1000, width: 1920, height: 1000 },
      scaleFactor: 2,
    };

    expect(monitorUnderFeet([DOCKLESS], { x: 500, y: 0 }, 1)).toBe(DOCKLESS);
    expect(monitorUnderFeet([DOCKLESS], { x: 500, y: -200 }, 1)).toBe(DOCKLESS);
  });
});

describe("descentEdges", () => {
  const BUILTIN: ScreenMonitor = {
    bounds: { x: 0, y: 0, width: 1728, height: 1117 },
    workArea: { x: 0, y: 50, width: 1728, height: 967 },
    scaleFactor: 2,
  };
  const UPPER_LEFT: ScreenMonitor = {
    bounds: { x: -1042, y: -1080, width: 1920, height: 1080 },
    workArea: { x: -1042, y: -1055, width: 1920, height: 1055 },
    scaleFactor: 1,
  };
  const UPPER_RIGHT: ScreenMonitor = {
    bounds: { x: 878, y: -1080, width: 1920, height: 1080 },
    workArea: { x: 878, y: -1055, width: 1920, height: 1055 },
    scaleFactor: 1,
  };
  const MONITORS = [BUILTIN, UPPER_LEFT, UPPER_RIGHT];

  it("returns the lower monitor's left edge from the upper-left display", () => {
    expect(descentEdges(MONITORS, UPPER_LEFT)).toEqual([
      { side: "right", edgeX: 0, topY: 0, bottomY: 1017 },
    ]);
  });

  it("returns the lower monitor's right edge from the upper-right display", () => {
    expect(descentEdges(MONITORS, UPPER_RIGHT)).toEqual([
      { side: "left", edgeX: 1728, topY: 0, bottomY: 1017 },
    ]);
  });

  it("returns no descent edge from the lower display", () => {
    expect(descentEdges(MONITORS, BUILTIN)).toEqual([]);
  });

  it("excludes lower-monitor edges flush with the upper work-area edges", () => {
    const FLUSH_LOWER: ScreenMonitor = {
      bounds: { x: -1042, y: 0, width: 1920, height: 1117 },
      workArea: { x: -1042, y: 50, width: 1920, height: 967 },
      scaleFactor: 2,
    };
    expect(descentEdges([FLUSH_LOWER, UPPER_LEFT], UPPER_LEFT)).toEqual([]);
  });
});

describe("edgeAtSegmentEnd", () => {
  const rightEdge = { side: "right" as const, edgeX: 0, topY: 0, bottomY: 1017 };

  it("matches a lower left edge to the segment's right window-origin end", () => {
    expect(
      edgeAtSegmentEnd(
        [rightEdge],
        { left: -992, right: -400 },
        { left: 0, width: 400 },
        400,
        -700,
      ),
    ).toBe(rightEdge);
  });

  it("returns null when the segment ends do not reach an edge", () => {
    expect(
      edgeAtSegmentEnd(
        [rightEdge],
        { left: -992, right: -500 },
        { left: 0, width: 400 },
        400,
        -700,
      ),
    ).toBeNull();
  });

  it("chooses the matching end nearer the current x", () => {
    const leftEdge = { side: "left" as const, edgeX: 0, topY: 0, bottomY: 900 };
    const otherRightEdge = { side: "right" as const, edgeX: 200, topY: 0, bottomY: 900 };
    const edges = [leftEdge, otherRightEdge];
    const segment = { left: 0, right: 100 };

    expect(edgeAtSegmentEnd(edges, segment, { left: 0, width: 100 }, 100, 10)).toBe(leftEdge);
    expect(edgeAtSegmentEnd(edges, segment, { left: 0, width: 100 }, 100, 90)).toBe(otherRightEdge);
  });

  it("matches a segment end cut by a scale seam to the lower monitor's edge by the window edge", () => {
    const upper: ScreenMonitor = {
      bounds: { x: 0, y: -1080, width: 1920, height: 1080 },
      workArea: { x: 0, y: -1080, width: 1920, height: 1080 },
      scaleFactor: 1,
    };
    const lower: ScreenMonitor = {
      bounds: { x: 1800, y: 0, width: 500, height: 500 },
      workArea: { x: 1800, y: 0, width: 500, height: 500 },
      scaleFactor: 2,
    };
    const body = { left: 140, width: 120 };
    const [segment] = floorSegments([upper, lower], upper, body, 400, 180);
    const edge = { side: "right" as const, edgeX: 1800, topY: 0, bottomY: 500 };

    expect(edgeAtSegmentEnd([edge], segment, body, 400, 1300)).toBe(edge);
  });
});

describe("floorSegments", () => {
  const NEIGHBOUR: ScreenMonitor = {
    bounds: { x: 1920, y: 0, width: 1920, height: 1080 },
    workArea: { x: 1920, y: 25, width: 1920, height: 1030 },
    scaleFactor: 1,
  };
  /** Same floor line as LEFT/NEIGHBOUR, but a different scale factor. */
  const DIFFERENT_SCALE: ScreenMonitor = {
    bounds: { x: 1920, y: 0, width: 960, height: 540 },
    workArea: { x: 960, y: 25, width: 960, height: 1030 },
    scaleFactor: 2,
  };
  /** Floor line 100 points below LEFT/NEIGHBOUR's — not the same floor. */
  const DIFFERENT_FLOOR: ScreenMonitor = {
    bounds: { x: 1920, y: 0, width: 1920, height: 1180 },
    workArea: { x: 1920, y: 25, width: 1920, height: 1130 },
    scaleFactor: 1,
  };
  /** Same floor line, but a 200-point horizontal gap — not contiguous. */
  const GAPPED: ScreenMonitor = {
    bounds: { x: 2120, y: 0, width: 1920, height: 1080 },
    workArea: { x: 2120, y: 25, width: 1920, height: 1030 },
    scaleFactor: 1,
  };
  /** A third monitor continuing the floor past NEIGHBOUR's own right edge. */
  const THIRD: ScreenMonitor = {
    bounds: { x: 3840, y: 0, width: 1280, height: 1080 },
    workArea: { x: 3840, y: 25, width: 1280, height: 1030 },
    scaleFactor: 1,
  };

  it("starts with the monitor's own work-area x-range", () => {
    expect(floorSegments([LEFT], LEFT, { left: 0, width: 0 }, 0, 0)).toEqual([
      { left: 0, right: 1920 },
    ]);
  });

  it("merges a same-floor, same-scale neighbour that touches it", () => {
    expect(floorSegments([LEFT, NEIGHBOUR], LEFT, { left: 0, width: 0 }, 0, 0)).toEqual([
      { left: 0, right: 3840 },
    ]);
  });

  it("does not merge a monitor with a different floor line", () => {
    expect(floorSegments([LEFT, DIFFERENT_FLOOR], LEFT, { left: 0, width: 0 }, 0, 0)).toEqual([
      { left: 0, right: 1920 },
    ]);
  });

  it("does not merge a monitor with a different scale factor", () => {
    expect(floorSegments([LEFT, DIFFERENT_SCALE], LEFT, { left: 0, width: 0 }, 0, 0)).toEqual([
      { left: 0, right: 1920 },
    ]);
  });

  it("does not merge a same-floor monitor that is not horizontally contiguous", () => {
    expect(floorSegments([LEFT, GAPPED], LEFT, { left: 0, width: 0 }, 0, 0)).toEqual([
      { left: 0, right: 1920 },
    ]);
  });

  it("chains a merge across three monitors", () => {
    // THIRD only touches the span once NEIGHBOUR has been absorbed, so this order
    // fails after a single forward pass and needs the repeat to find it.
    expect(floorSegments([LEFT, THIRD, NEIGHBOUR], LEFT, { left: 0, width: 0 }, 0, 0)).toEqual([
      { left: 0, right: 5120 },
    ]);
  });

  it("shrinks the right edge by the window width", () => {
    expect(floorSegments([LEFT], LEFT, { left: 0, width: 400 }, 400, 0)).toEqual([
      { left: 0, right: 1520 },
    ]);
  });

  describe("cutting for a monitor below the hang", () => {
    /** Built-in: 1728×1117 points at (0,0), scale 2 — sits directly under the row above. */
    const BUILTIN: ScreenMonitor = {
      bounds: { x: 0, y: 0, width: 1728, height: 1117 },
      workArea: { x: 0, y: 0, width: 1728, height: 1117 },
      scaleFactor: 2,
    };
    /** 1920×1080 points at (−1042, −1080), scale 1 — floor line (no dock) at y = 0. */
    const UPPER_LEFT: ScreenMonitor = {
      bounds: { x: -1042, y: -1080, width: 1920, height: 1080 },
      workArea: { x: -1042, y: -1080, width: 1920, height: 1080 },
      scaleFactor: 1,
    };
    /** 1920×1080 points at (878, −1080), scale 1 — floor line (no dock) at y = 0. */
    const UPPER_RIGHT: ScreenMonitor = {
      bounds: { x: 878, y: -1080, width: 1920, height: 1080 },
      workArea: { x: 878, y: -1080, width: 1920, height: 1080 },
      scaleFactor: 1,
    };
    const MONITORS = [BUILTIN, UPPER_LEFT, UPPER_RIGHT];

    it("removes the stretch where a 400-point window's hang would overlap the monitor below", () => {
      expect(floorSegments(MONITORS, UPPER_LEFT, { left: 0, width: 400 }, 400, 153)).toEqual([
        { left: -1042, right: -400 },
        { left: 1728, right: 2398 },
      ]);
    });

    it("does not cut when the window casts no hang below the floor", () => {
      expect(floorSegments(MONITORS, UPPER_LEFT, { left: 0, width: 400 }, 400, 0)).toEqual([
        { left: -1042, right: 2398 },
      ]);
    });

    it("does not cut a monitor whose top sits below the hang band", () => {
      const FAR_BELOW: ScreenMonitor = { ...BUILTIN, bounds: { ...BUILTIN.bounds, y: 400 } };
      expect(
        floorSegments(
          [FAR_BELOW, UPPER_LEFT, UPPER_RIGHT],
          UPPER_LEFT,
          { left: 0, width: 400 },
          400,
          153,
        ),
      ).toEqual([{ left: -1042, right: 2398 }]);
    });

    it("does not cut a monitor whose top sits exactly at the hang band's far edge", () => {
      // Top 153 points == floor (0) + hangPx (153), excluded.
      const AT_BOUNDARY: ScreenMonitor = { ...BUILTIN, bounds: { ...BUILTIN.bounds, y: 153 } };
      expect(
        floorSegments(
          [AT_BOUNDARY, UPPER_LEFT, UPPER_RIGHT],
          UPPER_LEFT,
          { left: 0, width: 400 },
          400,
          153,
        ),
      ).toEqual([{ left: -1042, right: 2398 }]);
    });

    it("cuts around two separate lower monitors of a different scale into three segments", () => {
      const SIDE: ScreenMonitor = {
        bounds: { x: 2300, y: 0, width: 50, height: 1117 },
        workArea: { x: 2300, y: 50, width: 50, height: 967 },
        scaleFactor: 2,
      };
      expect(
        floorSegments(
          [BUILTIN, SIDE, UPPER_LEFT, UPPER_RIGHT],
          UPPER_LEFT,
          { left: 0, width: 400 },
          400,
          153,
        ),
      ).toEqual([
        { left: -1042, right: -400 },
        { left: 1728, right: 1900 },
        { left: 2350, right: 2398 },
      ]);
    });

    it("returns no segments when a monitor below covers the entire span", () => {
      const FULL_CUT: ScreenMonitor = {
        bounds: { x: -700, y: 0, width: 3200, height: 1117 },
        workArea: { x: -700, y: 50, width: 3200, height: 967 },
        scaleFactor: 2,
      };
      expect(
        floorSegments(
          [FULL_CUT, UPPER_LEFT, UPPER_RIGHT],
          UPPER_LEFT,
          { left: 0, width: 400 },
          400,
          153,
        ),
      ).toEqual([]);
    });

    it("does not cut a same-scale monitor stacked directly below — the flash is a backing-scale mismatch, not any overlap", () => {
      const UPPER: ScreenMonitor = {
        bounds: { x: 0, y: -1080, width: 1920, height: 1080 },
        workArea: { x: 0, y: -1080, width: 1920, height: 1080 },
        scaleFactor: 1,
      };
      const LOWER: ScreenMonitor = {
        bounds: { x: 0, y: 0, width: 1920, height: 1080 },
        workArea: { x: 0, y: 0, width: 1920, height: 1080 },
        scaleFactor: 1,
      };
      expect(floorSegments([UPPER, LOWER], UPPER, { left: 0, width: 400 }, 400, 100)).toEqual([
        { left: 0, right: 1520 },
      ]);
    });
  });
});

describe("clampToWorkArea", () => {
  it("no-op when window is fully inside work area", () => {
    const r = clampToWorkArea(100, 100, 400, 600, 0, 0, 2560, 1440);
    expect(r).toEqual({ x: 100, y: 100 });
  });

  it("clamps left edge", () => {
    const r = clampToWorkArea(-50, 100, 400, 600, 0, 0, 2560, 1440);
    expect(r.x).toBe(0);
  });

  it("clamps right edge", () => {
    // x=2400 + w=400 = 2800 > 2560 → clamped to 2560-400=2160
    const r = clampToWorkArea(2400, 100, 400, 600, 0, 0, 2560, 1440);
    expect(r.x).toBe(2160);
  });

  it("clamps top edge", () => {
    const r = clampToWorkArea(100, -10, 400, 600, 0, 0, 2560, 1440);
    expect(r.y).toBe(0);
  });

  it("clamps bottom edge", () => {
    // y=1000 + h=600 = 1600 > 1440 → clamped to 840
    const r = clampToWorkArea(100, 1000, 400, 600, 0, 0, 2560, 1440);
    expect(r.y).toBe(840);
  });

  it("respects non-zero work area origin (secondary monitor)", () => {
    // Secondary monitor work area starts at x=1920
    const r = clampToWorkArea(1800, 50, 400, 600, 1920, 0, 1920, 1080);
    expect(r.x).toBe(1920); // clamped up to left edge
    expect(r.y).toBe(50);
  });
});


describe("readAvatarPosition", () => {
  /** Both monitors keep a 40px menu bar out of the work area, in screen points. */
  const MONITORS: ScreenMonitor[] = [
    {
      bounds: { x: 0, y: 0, width: 1000, height: 800 },
      workArea: { x: 0, y: 40, width: 1000, height: 760 },
      scaleFactor: 1,
    },
    {
      bounds: { x: 1000, y: 0, width: 2000, height: 1000 },
      workArea: { x: 1000, y: 40, width: 2000, height: 960 },
      scaleFactor: 1,
    },
  ];

  const read = (over: Record<string, unknown> = {}) =>
    Promise.resolve(
      screenGeometry.readAvatarPosition?.({
        getWindow: () => ({ frame: async () => ({ x: 520, y: 740, width: 400, height: 300 }) }),
        footprint: async () => ({
          feet: { x: 720, y: 741 },
          box: { x: 520, y: 541, width: 400, height: 200 },
          seat: { x: 720, y: 640 },
        }),
        listMonitors: async () => MONITORS,
        floorTolerancePx: () => 24,
        ...over,
      }),
    );

  it("finds the monitor her feet stand on when macOS left them a point and a half below its floor", async () => {
    // Monitor 0's floor is y 800; the window origin (-50, 520) is off every monitor (#2423).
    await expect(
      read({
        getWindow: () => ({
          frame: async () => ({ x: -50, y: 520, width: 200, height: 300 }),
        }),
        footprint: async () => ({
          feet: { x: 50, y: 801.7 },
          box: { x: 0, y: 601.7, width: 100, height: 200 },
          seat: { x: 50, y: 700 },
        }),
      }),
    ).resolves.toEqual({ x: -50, y: 520, monitor: 0 });
  });

  it("reports a null monitor when no monitor contains her", async () => {
    await expect(read({ listMonitors: async () => [] })).resolves.toEqual({
      x: 520,
      y: 740,
      monitor: null,
    });
  });

  it("answers null when the window frame cannot be read", async () => {
    await expect(
      read({
        getWindow: () => ({
          frame: async () => {
            throw new Error("no window");
          },
        }),
      }),
    ).resolves.toBeNull();
  });
});
