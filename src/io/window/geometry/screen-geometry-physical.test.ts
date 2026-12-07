/**
 * screen-geometry.test.ts — the monitor/floor math shared by every window mover.
 *
 * Pure geometry: no Tauri, no renderer. The walker, the faller, the climber and the
 * avatar executor all place the window through these functions, so the floor line
 * is defined once.
 */

import { describe, expect, it } from "vitest";
import {
  clampToFloorSegments,
  clampToWorkArea,
  descentEdges,
  edgeAtSegmentEnd,
  floorPx,
  floorSegments,
  logicalWorkArea,
  monitorAt,
  monitorAtLogical,
  type ScreenMonitor,
  toScreenMonitor,
} from "./screen-geometry-physical";

/** Menu bar 25px tall, no dock. */
const LEFT: ScreenMonitor = {
  position: { x: 0, y: 0 },
  size: { width: 1920, height: 1080 },
  workArea: { position: { x: 0, y: 25 }, size: { width: 1920, height: 1030 } },
  scaleFactor: 1,
};

const RIGHT: ScreenMonitor = {
  position: { x: 1920, y: 0 },
  size: { width: 1280, height: 1024 },
  workArea: { position: { x: 1920, y: 0 }, size: { width: 1280, height: 1000 } },
  scaleFactor: 1,
};

describe("monitorAt", () => {
  it("returns the monitor whose bounds contain the point", () => {
    expect(monitorAt([LEFT, RIGHT], 100, 100)).toBe(LEFT);
    expect(monitorAt([LEFT, RIGHT], 2000, 100)).toBe(RIGHT);
  });

  it("includes the top-left corner and excludes the far edges", () => {
    expect(monitorAt([LEFT], 0, 0)).toBe(LEFT);
    expect(monitorAt([LEFT], 1920, 0)).toBeNull();
    expect(monitorAt([LEFT], 0, 1080)).toBeNull();
  });

  it("returns null for a point on no monitor", () => {
    expect(monitorAt([LEFT, RIGHT], -10, 100)).toBeNull();
    expect(monitorAt([], 0, 0)).toBeNull();
  });
});

describe("monitorAtLogical", () => {
  /** Logical bounds [2000,3000]×[0,1000] — a physical-px fixture with a scale factor. */
  const SCALED: ScreenMonitor = {
    position: { x: 4000, y: 0 },
    size: { width: 2000, height: 2000 },
    workArea: { position: { x: 4000, y: 0 }, size: { width: 2000, height: 2000 } },
    scaleFactor: 2,
  };

  it("returns the monitor whose logical bounds contain the point", () => {
    expect(monitorAtLogical([LEFT, SCALED], 100, 100)).toBe(LEFT);
    expect(monitorAtLogical([LEFT, SCALED], 2500, 500)).toBe(SCALED);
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
  it("reports the work-area bottom in logical px", () => {
    expect(floorPx(LEFT)).toBe(1055);
    expect(floorPx(RIGHT)).toBe(1000);
  });

  it("divides the physical bottom by the monitor's own scale factor", () => {
    const scaled: ScreenMonitor = { ...LEFT, scaleFactor: 2 };
    expect(floorPx(scaled)).toBe(527.5);
  });
});

describe("toScreenMonitor", () => {
  it("copies the bounds and the scale factor a Tauri monitor carries, dropping everything else", () => {
    const tauriMonitor = {
      name: "Built-in",
      scaleFactor: 2,
      position: { x: 0, y: 0 },
      size: { width: 1920, height: 1080 },
      workArea: { position: { x: 0, y: 25 }, size: { width: 1920, height: 1030 } },
    };
    expect(toScreenMonitor(tauriMonitor)).toEqual({ ...LEFT, scaleFactor: 2 });
  });
});

describe("logicalWorkArea", () => {
  it("divides the work area by the monitor's own scale factor", () => {
    const scaled: ScreenMonitor = {
      position: { x: 0, y: 0 },
      size: { width: 3840, height: 2160 },
      workArea: { position: { x: 0, y: 50 }, size: { width: 3840, height: 2060 } },
      scaleFactor: 2,
    };
    expect(logicalWorkArea(scaled)).toEqual({ x: 0, y: 25, width: 1920, height: 1030 });
  });
});

describe("descentEdges", () => {
  const BUILTIN: ScreenMonitor = {
    position: { x: 0, y: 0 },
    size: { width: 3456, height: 2234 },
    workArea: { position: { x: 0, y: 100 }, size: { width: 3456, height: 1934 } },
    scaleFactor: 2,
  };
  const UPPER_LEFT: ScreenMonitor = {
    position: { x: -992, y: -1080 },
    size: { width: 1920, height: 1080 },
    workArea: { position: { x: -992, y: -1055 }, size: { width: 1920, height: 1055 } },
    scaleFactor: 1,
  };
  const UPPER_RIGHT: ScreenMonitor = {
    position: { x: 928, y: -1080 },
    size: { width: 1920, height: 1080 },
    workArea: { position: { x: 928, y: -1055 }, size: { width: 1920, height: 1055 } },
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
      position: { x: -1984, y: 0 },
      size: { width: 3840, height: 2234 },
      workArea: { position: { x: -1984, y: 100 }, size: { width: 3840, height: 1934 } },
      scaleFactor: 2,
    };
    expect(descentEdges([FLUSH_LOWER, UPPER_LEFT], UPPER_LEFT)).toEqual([]);
  });
});

describe("edgeAtSegmentEnd", () => {
  const rightEdge = { side: "right" as const, edgeX: 0, topY: 0, bottomY: 1017 };

  it("matches a lower left edge to the segment's right window-origin end", () => {
    expect(edgeAtSegmentEnd([rightEdge], { left: -992, right: -400 }, 400, -700)).toBe(rightEdge);
  });

  it("returns null when the segment ends do not reach an edge", () => {
    expect(edgeAtSegmentEnd([rightEdge], { left: -992, right: -500 }, 400, -700)).toBeNull();
  });

  it("chooses the matching end nearer the current x", () => {
    const leftEdge = { side: "left" as const, edgeX: 0, topY: 0, bottomY: 900 };
    const otherRightEdge = { side: "right" as const, edgeX: 200, topY: 0, bottomY: 900 };
    const edges = [leftEdge, otherRightEdge];
    const segment = { left: 0, right: 100 };

    expect(edgeAtSegmentEnd(edges, segment, 100, 10)).toBe(leftEdge);
    expect(edgeAtSegmentEnd(edges, segment, 100, 90)).toBe(otherRightEdge);
  });
});

describe("floorSegments", () => {
  const NEIGHBOUR: ScreenMonitor = {
    position: { x: 1920, y: 0 },
    size: { width: 1920, height: 1080 },
    workArea: { position: { x: 1920, y: 25 }, size: { width: 1920, height: 1030 } },
    scaleFactor: 1,
  };
  /** Same floor line as LEFT/NEIGHBOUR, but a different scale factor. */
  const DIFFERENT_SCALE: ScreenMonitor = {
    ...NEIGHBOUR,
    position: { x: 3840, y: 0 },
    scaleFactor: 2,
    workArea: { position: { x: 1920, y: 50 }, size: { width: 1920, height: 2060 } },
  };
  /** Floor line 100 px below LEFT/NEIGHBOUR's — not the same floor. */
  const DIFFERENT_FLOOR: ScreenMonitor = {
    position: { x: 1920, y: 0 },
    size: { width: 1920, height: 1180 },
    workArea: { position: { x: 1920, y: 25 }, size: { width: 1920, height: 1130 } },
    scaleFactor: 1,
  };
  /** Same floor line, but a 200 px horizontal gap — not contiguous. */
  const GAPPED: ScreenMonitor = {
    position: { x: 2120, y: 0 },
    size: { width: 1920, height: 1080 },
    workArea: { position: { x: 2120, y: 25 }, size: { width: 1920, height: 1030 } },
    scaleFactor: 1,
  };
  /** A third monitor continuing the floor past NEIGHBOUR's own right edge. */
  const THIRD: ScreenMonitor = {
    position: { x: 3840, y: 0 },
    size: { width: 1280, height: 1080 },
    workArea: { position: { x: 3840, y: 25 }, size: { width: 1280, height: 1030 } },
    scaleFactor: 1,
  };

  it("starts with the monitor's own work-area x-range", () => {
    expect(floorSegments([LEFT], LEFT, 0, 0)).toEqual([{ left: 0, right: 1920 }]);
  });

  it("merges a same-floor, same-scale neighbour that touches it", () => {
    expect(floorSegments([LEFT, NEIGHBOUR], LEFT, 0, 0)).toEqual([{ left: 0, right: 3840 }]);
  });

  it("does not merge a monitor with a different floor line", () => {
    expect(floorSegments([LEFT, DIFFERENT_FLOOR], LEFT, 0, 0)).toEqual([{ left: 0, right: 1920 }]);
  });

  it("does not merge a monitor with a different scale factor", () => {
    expect(floorSegments([LEFT, DIFFERENT_SCALE], LEFT, 0, 0)).toEqual([{ left: 0, right: 1920 }]);
  });

  it("does not merge a same-floor monitor that is not horizontally contiguous", () => {
    expect(floorSegments([LEFT, GAPPED], LEFT, 0, 0)).toEqual([{ left: 0, right: 1920 }]);
  });

  it("chains a merge across three monitors", () => {
    // THIRD only touches the span once NEIGHBOUR has been absorbed, so this order
    // fails after a single forward pass and needs the repeat to find it.
    expect(floorSegments([LEFT, THIRD, NEIGHBOUR], LEFT, 0, 0)).toEqual([{ left: 0, right: 5120 }]);
  });

  it("shrinks the right edge by the window width", () => {
    expect(floorSegments([LEFT], LEFT, 400, 0)).toEqual([{ left: 0, right: 1520 }]);
  });

  describe("cutting for a monitor below the hang", () => {
    /** Built-in: 1728×1117 logical at (0,0), scale 2 — sits directly under the row above. */
    const BUILTIN: ScreenMonitor = {
      position: { x: 0, y: 0 },
      size: { width: 3456, height: 2234 },
      workArea: { position: { x: 0, y: 100 }, size: { width: 3456, height: 1934 } },
      scaleFactor: 2,
    };
    /** 1920×1080 logical at (−992, −1080), scale 1 — floor line (no dock) at y = 0. */
    const UPPER_LEFT: ScreenMonitor = {
      position: { x: -992, y: -1080 },
      size: { width: 1920, height: 1080 },
      workArea: { position: { x: -992, y: -1055 }, size: { width: 1920, height: 1055 } },
      scaleFactor: 1,
    };
    /** 1920×1080 logical at (928, −1080), scale 1 — floor line (no dock) at y = 0. */
    const UPPER_RIGHT: ScreenMonitor = {
      position: { x: 928, y: -1080 },
      size: { width: 1920, height: 1080 },
      workArea: { position: { x: 928, y: -1055 }, size: { width: 1920, height: 1055 } },
      scaleFactor: 1,
    };
    const MONITORS = [BUILTIN, UPPER_LEFT, UPPER_RIGHT];

    it("removes the stretch where a 400 px window's hang would overlap the monitor below", () => {
      expect(floorSegments(MONITORS, UPPER_LEFT, 400, 153)).toEqual([
        { left: -992, right: -400 },
        { left: 1728, right: 2448 },
      ]);
    });

    it("does not cut when the window casts no hang below the floor", () => {
      expect(floorSegments(MONITORS, UPPER_LEFT, 400, 0)).toEqual([{ left: -992, right: 2448 }]);
    });

    it("does not cut a monitor whose top sits below the hang band", () => {
      const FAR_BELOW: ScreenMonitor = { ...BUILTIN, position: { x: 0, y: 400 } };
      expect(floorSegments([FAR_BELOW, UPPER_LEFT, UPPER_RIGHT], UPPER_LEFT, 400, 153)).toEqual([
        { left: -992, right: 2448 },
      ]);
    });

    it("does not cut a monitor whose top sits exactly at the hang band's far edge", () => {
      // Logical top 153 (physical 306 at scale 2) == floor (0) + hangPx (153), excluded.
      const AT_BOUNDARY: ScreenMonitor = { ...BUILTIN, position: { x: 0, y: 306 } };
      expect(floorSegments([AT_BOUNDARY, UPPER_LEFT, UPPER_RIGHT], UPPER_LEFT, 400, 153)).toEqual([
        { left: -992, right: 2448 },
      ]);
    });

    it("cuts around two separate lower monitors of a different scale into three segments", () => {
      const SIDE: ScreenMonitor = {
        position: { x: 4600, y: 0 },
        size: { width: 100, height: 2234 },
        workArea: { position: { x: 4600, y: 100 }, size: { width: 100, height: 1934 } },
        scaleFactor: 2,
      };
      expect(floorSegments([BUILTIN, SIDE, UPPER_LEFT, UPPER_RIGHT], UPPER_LEFT, 400, 153)).toEqual(
        [
          { left: -992, right: -400 },
          { left: 1728, right: 1900 },
          { left: 2350, right: 2448 },
        ],
      );
    });

    it("returns no segments when a monitor below covers the entire span", () => {
      const FULL_CUT: ScreenMonitor = {
        position: { x: -1200, y: 0 },
        size: { width: 6100, height: 2234 },
        workArea: { position: { x: -1200, y: 100 }, size: { width: 6100, height: 1934 } },
        scaleFactor: 2,
      };
      expect(floorSegments([FULL_CUT, UPPER_LEFT, UPPER_RIGHT], UPPER_LEFT, 400, 153)).toEqual([]);
    });

    it("does not cut a same-scale monitor stacked directly below — the flash is a backing-scale mismatch, not any overlap", () => {
      const UPPER: ScreenMonitor = {
        position: { x: 0, y: -1080 },
        size: { width: 1920, height: 1080 },
        workArea: { position: { x: 0, y: -1080 }, size: { width: 1920, height: 1080 } },
        scaleFactor: 1,
      };
      const LOWER: ScreenMonitor = {
        position: { x: 0, y: 0 },
        size: { width: 1920, height: 1080 },
        workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } },
        scaleFactor: 1,
      };
      expect(floorSegments([UPPER, LOWER], UPPER, 400, 100)).toEqual([{ left: 0, right: 1520 }]);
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
