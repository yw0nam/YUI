/** plan.test.ts — the slide's screen limit and choosing the window, side and standing place to push. */

import { describe, expect, it } from "vitest";
import type { ScreenRect, WindowPushAction } from "../../../../contract";
import type { ScreenMonitor } from "../../../../io/window/geometry/screen-geometry";
import { type ListedWindow, type PushSide, planPush, slideEnd, type WalkableSegment } from "./plan";

/** A 1920 × 1080 screen with a 40 pt dock; its floor is y = 1040. */
const MONITOR: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 40, width: 1920, height: 1000 },
  scaleFactor: 1,
};

/** A second screen directly to its right. */
const RIGHT_MONITOR: ScreenMonitor = {
  bounds: { x: 1920, y: 0, width: 1280, height: 1080 },
  workArea: { x: 1920, y: 40, width: 1280, height: 1000 },
  scaleFactor: 1,
};

/** A taller screen to its right, whose floor is y = 1400. */
const TALL_RIGHT_MONITOR: ScreenMonitor = {
  bounds: { x: 1920, y: 0, width: 2560, height: 1440 },
  workArea: { x: 1920, y: 40, width: 2560, height: 1360 },
  scaleFactor: 1,
};

/** The worked three-screen layout: a 1728x1117 lower screen and two 1920x1080 screens above it. */
const LOWER_SCREEN: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1728, height: 1117 },
  workArea: { x: 0, y: 0, width: 1728, height: 1117 },
  scaleFactor: 2,
};
const UPPER_LEFT_SCREEN: ScreenMonitor = {
  bounds: { x: -1042, y: -1080, width: 1920, height: 1080 },
  workArea: { x: -1042, y: -1080, width: 1920, height: 1080 },
  scaleFactor: 1,
};
const UPPER_RIGHT_SCREEN: ScreenMonitor = {
  bounds: { x: 878, y: -1080, width: 1920, height: 1080 },
  workArea: { x: 878, y: -1080, width: 1920, height: 1080 },
  scaleFactor: 1,
};

type SlideEndCase = {
  name: string;
  frame: ScreenRect;
  direction: -1 | 1;
  distance: number;
  monitors: ScreenMonitor[];
  whole: boolean;
  expected: number;
};

describe("slideEnd", () => {
  it.each<SlideEndCase>([
    {
      name: "free",
      frame: { x: 100, y: 200, width: 400, height: 300 },
      direction: 1,
      distance: 300,
      monitors: [MONITOR],
      whole: false,
      expected: 400,
    },
    {
      name: "cut at half",
      frame: { x: 1500, y: 200, width: 400, height: 300 },
      direction: 1,
      distance: 420,
      monitors: [MONITOR],
      whole: false,
      expected: 1718,
    },
    {
      name: "keeps its centre on the screen width when its centre height is below every monitor",
      frame: { x: 1500, y: 800, width: 500, height: 680 },
      direction: 1,
      distance: 420,
      monitors: [MONITOR],
      whole: false,
      expected: 1668,
    },
    {
      name: "cut whole",
      frame: { x: 1500, y: 200, width: 400, height: 300 },
      direction: 1,
      distance: 420,
      monitors: [MONITOR],
      whole: true,
      expected: 1520,
    },
    {
      name: "does not move when its centre is on no monitor",
      frame: { x: 1700, y: 200, width: 500, height: 300 },
      direction: 1,
      distance: 420,
      monitors: [MONITOR],
      whole: true,
      expected: 1700,
    },
    {
      name: "travels the wanted distance at most back into the work area",
      frame: { x: -500, y: 200, width: 1200, height: 300 },
      direction: 1,
      distance: 300,
      monitors: [MONITOR],
      whole: true,
      expected: -200,
    },
    {
      name: "into the adjoining monitor",
      frame: { x: 1500, y: 200, width: 400, height: 300 },
      direction: 1,
      distance: 420,
      monitors: [MONITOR, RIGHT_MONITOR],
      whole: false,
      expected: 1920,
    },
  ])("$name", ({ frame, direction, distance, monitors, whole, expected }) => {
    expect(slideEnd({ frame, direction, distance, monitors, whole })).toBe(expected);
  });
});

const SETTINGS: ListedWindow = { x: 1300, y: 300, width: 500, height: 680, ownLabel: "settings" };
const SQUEEZED_SETTINGS: ListedWindow = {
  x: 1400,
  y: 300,
  width: 500,
  height: 680,
  ownLabel: "settings",
};
const SETTINGS_RIGHT: ListedWindow = {
  x: 2500,
  y: 300,
  width: 500,
  height: 680,
  ownLabel: "settings",
};
const TALL_SETTINGS_RIGHT: ListedWindow = { ...SETTINGS_RIGHT, height: 1000 };
const THREADS: ListedWindow = { x: 700, y: 300, width: 500, height: 680, ownLabel: "threads" };
/** A foreign app window on her floor, nearer to her than THREADS. */
const FOREIGN: ListedWindow = { x: 14, y: 300, width: 500, height: 680, ownLabel: null };
const HIGH_SETTINGS: ListedWindow = { x: 900, y: 0, width: 500, height: 600, ownLabel: "settings" };
const UPPER_SETTINGS: ListedWindow = {
  x: 2050,
  y: -800,
  width: 500,
  height: 700,
  ownLabel: "settings",
};
/** Settings 1160 × 712 centred on the upper-left screen; its nearer right side hangs over the laptop. */
const CENTRED_UPPER_SETTINGS: ListedWindow = {
  x: -662,
  y: -896,
  width: 1160,
  height: 712,
  ownLabel: "settings",
};
/** A window on the upper-right screen whose two sides both hang over the laptop. */
const OVER_LAPTOP_SETTINGS: ListedWindow = {
  x: 900,
  y: -896,
  width: 500,
  height: 712,
  ownLabel: "settings",
};
/** Her window hangs 149 pt below her feet on the laptop floor. */
const HANGING_PET_FRAME: ScreenRect = { x: 500, y: 757, width: 300, height: 509 };
const LAPTOP_FEET = { x: 650, y: 1117 };
const LAPTOP_BODY: ScreenRect = { x: 570, y: 817, width: 160, height: 300 };
const LAPTOP_THREADS: ListedWindow = {
  x: 700,
  y: 300,
  width: 500,
  height: 680,
  ownLabel: "threads",
};
const LOWER_SETTINGS: ListedWindow = {
  x: 170,
  y: 300,
  width: 1160,
  height: 700,
  ownLabel: "settings",
};
const FAR_THREADS: ListedWindow = { x: 1300, y: 300, width: 500, height: 680, ownLabel: "threads" };
/** Its left side's standing place is at x 600.6, a segment edge; her pet window rounded sits at 601. */
const EDGE_THREADS: ListedWindow = {
  x: 886.6,
  y: 300,
  width: 500,
  height: 680,
  ownLabel: "threads",
};
const LEFT_COVER: ListedWindow = { x: 500, y: 0, width: 400, height: 1080, ownLabel: null };
const FULL_COVER: ListedWindow = { x: 0, y: 0, width: 1920, height: 1080, ownLabel: null };

/** Her feet on the floor, 150 pt right of her window's origin and 360 pt below its top. */
const PET_FRAME: ScreenRect = { x: 500, y: 680, width: 300, height: 400 };
const FEET = { x: 650, y: 1040 };
const BODY: ScreenRect = { x: 570, y: 740, width: 160, height: 300 };
const WALKABLE: WalkableSegment[] = [{ left: 0, right: 1620 }];
/** Two floor stretches with a cut-out between them; PET_FRAME.x (500) stands in the first. */
const TWO_SEGMENTS: WalkableSegment[] = [
  { left: 0, right: 600 },
  { left: 900, right: 1620 },
];

type PlanPushCase = {
  name: string;
  windows: ListedWindow[];
  targets: string[];
  /** The pushable-window predicate when the case is not about own labels. */
  canPush?: (window: ListedWindow) => boolean;
  body?: ScreenRect;
  feet?: { x: number; y: number };
  petFrame?: ScreenRect;
  monitors?: ScreenMonitor[];
  walkable?: WalkableSegment[];
  floorOnly?: boolean;
  clip?: WindowPushAction;
  expected: {
    window: ListedWindow;
    side: PushSide;
    standX: number;
    standY: number;
    endX: number;
    walk: boolean;
  } | null;
};

describe("planPush", () => {
  it.each<PlanPushCase>([
    {
      name: "takes the side with room",
      windows: [SETTINGS],
      targets: ["settings"],
      feet: { x: 1700, y: 1040 },
      petFrame: { x: 1550, y: 680, width: 300, height: 400 },
      body: { x: 1620, y: 740, width: 160, height: 300 },
      clip: "push",
      expected: {
        window: SETTINGS,
        side: "left",
        standX: 1014,
        standY: 680,
        endX: 1420,
        walk: true,
      },
    },
    {
      name: "takes the nearest of an own and a foreign window",
      windows: [FOREIGN, THREADS],
      targets: ["threads"],
      canPush: () => true,
      clip: "push",
      expected: {
        window: FOREIGN,
        side: "right",
        standX: 500,
        standY: 680,
        endX: -250,
        walk: true,
      },
    },
    {
      name: "skips a covered edge",
      windows: [LEFT_COVER, THREADS],
      targets: ["threads"],
      clip: "kick",
      expected: {
        window: THREADS,
        side: "right",
        standX: 1186,
        standY: 680,
        endX: 280,
        walk: true,
      },
    },
    {
      name: "skips a window above her reach when floorOnly",
      windows: [HIGH_SETTINGS, THREADS],
      targets: ["settings", "threads"],
      floorOnly: true,
      clip: "push",
      expected: {
        window: THREADS,
        side: "left",
        standX: 414,
        standY: 680,
        endX: 1000,
        walk: true,
      },
    },
    {
      name: "appears beside a Settings window on the right-hand monitor",
      windows: [SETTINGS_RIGHT],
      targets: ["settings"],
      monitors: [MONITOR, RIGHT_MONITOR],
      floorOnly: false,
      clip: "push",
      expected: {
        window: SETTINGS_RIGHT,
        side: "left",
        standX: 2214,
        standY: 680,
        endX: 2700,
        walk: false,
      },
    },
    {
      name: "appears on the floor of the monitor that holds the window",
      windows: [TALL_SETTINGS_RIGHT],
      targets: ["settings"],
      monitors: [MONITOR, TALL_RIGHT_MONITOR],
      floorOnly: false,
      expected: {
        window: TALL_SETTINGS_RIGHT,
        side: "left",
        standX: 2214,
        standY: 1040,
        endX: 2800,
        walk: false,
      },
    },
    {
      name: "prefers a farther walkable side over a nearer one she cannot walk to",
      windows: [THREADS],
      targets: ["threads"],
      walkable: [{ left: 490, right: 1620 }],
      floorOnly: false,
      clip: "push",
      expected: {
        window: THREADS,
        side: "right",
        standX: 1186,
        standY: 680,
        endX: 400,
        walk: true,
      },
    },
    {
      name: "walks to a place in her own segment",
      windows: [THREADS],
      targets: ["threads"],
      walkable: TWO_SEGMENTS,
      clip: "kick",
      expected: {
        window: THREADS,
        side: "left",
        standX: 414,
        standY: 680,
        endX: 1120,
        walk: true,
      },
    },
    {
      name: "appears beside a window whose place is in the other segment",
      windows: [FAR_THREADS],
      targets: ["threads"],
      walkable: TWO_SEGMENTS,
      floorOnly: false,
      clip: "kick",
      expected: {
        window: FAR_THREADS,
        side: "left",
        standX: 1014,
        standY: 680,
        endX: 1668,
        walk: false,
      },
    },
    {
      name: "takes no place beyond her segment for an idle push",
      windows: [FAR_THREADS],
      targets: ["threads"],
      walkable: TWO_SEGMENTS,
      floorOnly: true,
      clip: "push",
      expected: null,
    },
    {
      name: "takes the side in her segment even when the other side is nearer",
      windows: [THREADS],
      targets: ["threads"],
      walkable: [
        { left: 0, right: 500 },
        { left: 600, right: 1200 },
      ],
      petFrame: { x: 620, y: 680, width: 300, height: 400 },
      feet: { x: 770, y: 1040 },
      body: { x: 690, y: 740, width: 160, height: 300 },
      floorOnly: false,
      clip: "kick",
      expected: {
        window: THREADS,
        side: "right",
        standX: 1186,
        standY: 680,
        endX: 280,
        walk: true,
      },
    },
    {
      name: "walks to a place at the edge of a segment when the rounded pet window sits half a point outside",
      windows: [EDGE_THREADS],
      targets: ["threads"],
      walkable: [{ left: 0, right: 600.6 }],
      petFrame: { x: 601, y: 680, width: 300, height: 400 },
      feet: { x: 751, y: 1040 },
      body: { x: 671, y: 740, width: 160, height: 300 },
      floorOnly: true,
      clip: "push",
      expected: {
        window: EDGE_THREADS,
        side: "left",
        standX: 600.6,
        standY: 680,
        endX: 1186.6,
        walk: true,
      },
    },
    {
      name: "walks although her feet are a fraction below the floor",
      windows: [THREADS],
      targets: ["threads"],
      feet: { x: 650, y: 1040.25 },
      petFrame: { x: 500, y: 680.25, width: 300, height: 400 },
      body: { x: 570, y: 740.25, width: 160, height: 300 },
      expected: {
        window: THREADS,
        side: "left",
        standX: 414,
        standY: 680.25,
        endX: 1000,
        walk: true,
      },
    },
    {
      name: "does not appear where her body would leave the work area",
      windows: [LOWER_SETTINGS],
      targets: ["settings"],
      monitors: [{ ...MONITOR, workArea: { x: 0, y: 40, width: 1200, height: 1000 } }],
      walkable: [],
      floorOnly: false,
      clip: "push",
      expected: null,
    },
    {
      name: "skips a window that could move less than 40 pt",
      windows: [SQUEEZED_SETTINGS],
      targets: ["settings"],
      expected: null,
    },
    {
      name: "appears on the upper monitor when the window above her is out of reach from her floor",
      windows: [UPPER_SETTINGS],
      targets: ["settings"],
      monitors: [LOWER_SCREEN, UPPER_RIGHT_SCREEN],
      feet: { x: 650, y: 1117 },
      petFrame: { x: 500, y: 757, width: 300, height: 400 },
      body: { x: 570, y: 817, width: 160, height: 300 },
      walkable: [{ left: 0, right: 1620 }],
      floorOnly: false,
      clip: "kick",
      expected: {
        window: UPPER_SETTINGS,
        side: "left",
        standX: 1764,
        standY: -360,
        endX: 2298,
        walk: false,
      },
    },
    {
      name: "appears on the outer side of a window on an upper screen when the nearer side hangs over the laptop",
      windows: [CENTRED_UPPER_SETTINGS],
      targets: ["settings"],
      monitors: [LOWER_SCREEN, UPPER_LEFT_SCREEN, UPPER_RIGHT_SCREEN],
      feet: LAPTOP_FEET,
      petFrame: HANGING_PET_FRAME,
      body: LAPTOP_BODY,
      floorOnly: false,
      clip: "kick",
      expected: {
        window: CENTRED_UPPER_SETTINGS,
        side: "left",
        standX: -948,
        standY: -360,
        endX: -282,
        walk: false,
      },
    },
    {
      name: "gives no place when both sides of a window on an upper screen hang over the laptop",
      windows: [OVER_LAPTOP_SETTINGS],
      targets: ["settings"],
      monitors: [LOWER_SCREEN, UPPER_LEFT_SCREEN, UPPER_RIGHT_SCREEN],
      feet: LAPTOP_FEET,
      petFrame: HANGING_PET_FRAME,
      body: LAPTOP_BODY,
      floorOnly: false,
      clip: "kick",
      expected: null,
    },
    {
      name: "still walks to a window on her own monitor",
      windows: [LAPTOP_THREADS],
      targets: ["threads"],
      monitors: [LOWER_SCREEN, UPPER_RIGHT_SCREEN],
      feet: { x: 650, y: 1117 },
      petFrame: { x: 500, y: 757, width: 300, height: 400 },
      body: { x: 570, y: 817, width: 160, height: 300 },
      walkable: [{ left: 0, right: 1620 }],
      floorOnly: true,
      clip: "kick",
      expected: {
        window: LAPTOP_THREADS,
        side: "left",
        standX: 414,
        standY: 757,
        endX: 1120,
        walk: true,
      },
    },
    {
      name: "checks her body box against the monitor she appears on, not a stacked one",
      windows: [LOWER_SETTINGS],
      targets: ["settings"],
      monitors: [LOWER_SCREEN, UPPER_LEFT_SCREEN, UPPER_RIGHT_SCREEN],
      feet: { x: -100, y: 0 },
      petFrame: { x: -250, y: -360, width: 300, height: 400 },
      body: { x: -180, y: -300, width: 160, height: 300 },
      walkable: [],
      floorOnly: false,
      clip: "kick",
      expected: {
        window: LOWER_SETTINGS,
        side: "right",
        standX: 1316,
        standY: 757,
        endX: 0,
        walk: false,
      },
    },
    {
      name: "none fits gives null",
      windows: [FULL_COVER, THREADS],
      targets: ["threads"],
      floorOnly: true,
      clip: "push",
      expected: null,
    },
  ])("$name", ({ expected, ...row }) => {
    const canPush =
      row.canPush ??
      ((window: ListedWindow) =>
        window.ownLabel !== null && row.targets.includes(window.ownLabel));
    const result = planPush({
      windows: row.windows,
      canPush,
      monitors: row.monitors ?? [MONITOR],
      body: row.body ?? BODY,
      feet: row.feet ?? FEET,
      petFrame: row.petFrame ?? PET_FRAME,
      walkable: row.walkable ?? WALKABLE,
      pxPerMetre: 200,
      floorOnly: row.floorOnly ?? true,
      clip: row.clip ?? "push",
    });
    expect(result).toEqual(expected);
  });

  describe("the kick's reach", () => {
    // Her foot at the kick's contact height over the 1040 floor: 1040 − 0.96 m × 200 pt/m = 848.
    // A kick's foot may pass below the window's lower edge by 15 % of her height (BODY.height 300) = 45 pt.
    const JUST_REACHED: ListedWindow = {
      x: 700,
      y: 824,
      width: 500,
      height: 100,
      ownLabel: "settings",
    };
    const MISS_FIFTEEN: ListedWindow = {
      x: 700,
      y: 300,
      width: 500,
      height: 503,
      ownLabel: "settings",
    };
    const MISS_SIXTEEN: ListedWindow = {
      x: 700,
      y: 300,
      width: 500,
      height: 502,
      ownLabel: "settings",
    };
    /** A window in front over MISS_FIFTEEN's lower strip (779..803) but not over the air below it (848). */
    const OVER_STRIP: ListedWindow = { x: 0, y: 760, width: 1920, height: 40, ownLabel: null };
    /** Its top strip (884) hangs below her foot (848). */
    const BELOW_FOOT: ListedWindow = {
      x: 700,
      y: 860,
      width: 500,
      height: 120,
      ownLabel: "settings",
    };
    const place = (window: ListedWindow, walk: boolean) => ({
      window,
      side: "left" as const,
      standX: 414,
      standY: 680,
      endX: 1120,
      walk,
    });

    it.each<{
      name: string;
      windows: ListedWindow[];
      clip?: WindowPushAction;
      walkable?: WalkableSegment[];
      floorOnly?: boolean;
      expected: ReturnType<typeof place> | null;
    }>([
      {
        name: "walk: a window whose top strip is just at her foot",
        windows: [JUST_REACHED],
        expected: place(JUST_REACHED, true),
      },
      {
        name: "appear: a window whose top strip is just at her foot",
        windows: [JUST_REACHED],
        walkable: [],
        floorOnly: false,
        expected: place(JUST_REACHED, false),
      },
      {
        name: "walk: the lower edge 45 pt above her foot (15 % of her height)",
        windows: [MISS_FIFTEEN],
        expected: place(MISS_FIFTEEN, true),
      },
      {
        name: "appear: the lower edge 45 pt above her foot (15 % of her height)",
        windows: [MISS_FIFTEEN],
        walkable: [],
        floorOnly: false,
        expected: place(MISS_FIFTEEN, false),
      },
      {
        name: "walk: one point lower is out of reach",
        windows: [MISS_SIXTEEN],
        expected: null,
      },
      {
        name: "appear: one point lower is out of reach",
        windows: [MISS_SIXTEEN],
        walkable: [],
        floorOnly: false,
        expected: null,
      },
      {
        name: "a push at the same small miss is out of reach",
        windows: [MISS_FIFTEEN],
        clip: "push",
        expected: null,
      },
      {
        name: "a window over the lower strip of a small miss covers it",
        windows: [OVER_STRIP, MISS_FIFTEEN],
        expected: null,
      },
      {
        name: "walk: a window whose top strip hangs below her foot is not kicked",
        windows: [BELOW_FOOT],
        expected: null,
      },
      {
        name: "appear: a window whose top strip hangs below her foot is not kicked",
        windows: [BELOW_FOOT],
        walkable: [],
        floorOnly: false,
        expected: null,
      },
    ])("$name", ({ expected, ...row }) => {
      const result = planPush({
        windows: row.windows,
        canPush: (w) => w.ownLabel === "settings",
        monitors: [MONITOR],
        body: BODY,
        feet: FEET,
        petFrame: PET_FRAME,
        walkable: row.walkable ?? WALKABLE,
        pxPerMetre: 200,
        floorOnly: row.floorOnly ?? true,
        clip: row.clip ?? "kick",
      });
      expect(result).toEqual(expected);
    });
  });

  it("finds a place when her body box's bottom rounds a hair below the floor", () => {
    const left: ScreenMonitor = {
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 33, width: 1920, height: 1047 },
      scaleFactor: 1,
    };
    const right: ScreenMonitor = {
      bounds: { x: 1920, y: 0, width: 1920, height: 1080 },
      workArea: { x: 1920, y: 33, width: 1920, height: 1047 },
      scaleFactor: 1,
    };
    const feet = { x: 650, y: 1080 };
    const charHpx = 300.3;
    const width = 160;
    const result = planPush({
      windows: [{ x: 2500, y: 200, width: 1160, height: 800, ownLabel: "settings" }],
      canPush: (w) => w.ownLabel === "settings",
      monitors: [left, right],
      body: { x: feet.x - width / 2, y: feet.y - charHpx, width, height: charHpx },
      feet,
      petFrame: { x: 500, y: 680.1, width: 300, height: 400 },
      walkable: [{ left: 0, right: 1620 }],
      pxPerMetre: 200,
      floorOnly: false,
      clip: "push",
    });
    expect(result).toMatchObject({ side: "left", walk: false });
  });
});
