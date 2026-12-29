/** plan.test.ts — the slide's screen limit and choosing the window, side and standing place to push. */

import { describe, expect, it } from "vitest";
import type { ScreenRect } from "../../../../contract";
import type { ScreenMonitor } from "../../../../io/window/geometry/screen-geometry";
import {
  type ContactHeights,
  type ListedWindow,
  type PushClip,
  type PushSide,
  planPush,
  slideEnd,
  type WalkableSegment,
} from "./plan";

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
const HIGH_SETTINGS: ListedWindow = { x: 900, y: 0, width: 500, height: 600, ownLabel: "settings" };
const LOWER_SETTINGS: ListedWindow = {
  x: 170,
  y: 300,
  width: 1160,
  height: 700,
  ownLabel: "settings",
};
const HIGH_THIN_SETTINGS: ListedWindow = {
  x: 700,
  y: -90,
  width: 500,
  height: 200,
  ownLabel: "settings",
};
const LEFT_COVER: ListedWindow = { x: 500, y: 0, width: 400, height: 1080, ownLabel: null };
const FULL_COVER: ListedWindow = { x: 0, y: 0, width: 1920, height: 1080, ownLabel: null };

/** Her feet on the floor, 150 pt right of her window's origin and 360 pt below its top. */
const PET_FRAME: ScreenRect = { x: 500, y: 680, width: 300, height: 400 };
const FEET = { x: 650, y: 1040 };
const BODY: ScreenRect = { x: 570, y: 740, width: 160, height: 300 };
const WALKABLE: WalkableSegment[] = [{ left: 0, right: 1620 }];
const CONTACT_HEIGHTS: ContactHeights = { kick: 0.96, push: 1.08 };

type PlanPushCase = {
  name: string;
  windows: ListedWindow[];
  targets: string[];
  body?: ScreenRect;
  feet?: { x: number; y: number };
  petFrame?: ScreenRect;
  monitors?: ScreenMonitor[];
  walkable?: WalkableSegment[];
  floorOnly?: boolean;
  clip?: PushClip;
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
      walkable: [{ left: 900, right: 1620 }],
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
      name: "moves standY so the contact sits 24 pt inside the bottom edge",
      windows: [HIGH_SETTINGS],
      targets: ["settings"],
      floorOnly: false,
      clip: "push",
      expected: {
        window: HIGH_SETTINGS,
        side: "left",
        standX: 614,
        standY: 432,
        endX: 1200,
        walk: false,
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
      windows: [HIGH_THIN_SETTINGS],
      targets: ["settings"],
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
    const result = planPush({
      windows: row.windows,
      targets: row.targets,
      monitors: row.monitors ?? [MONITOR],
      body: row.body ?? BODY,
      feet: row.feet ?? FEET,
      petFrame: row.petFrame ?? PET_FRAME,
      walkable: row.walkable ?? WALKABLE,
      pxPerMetre: 200,
      contactHeights: CONTACT_HEIGHTS,
      floorOnly: row.floorOnly ?? true,
      clip: row.clip ?? "push",
    });
    expect(result).toEqual(expected);
  });

  it("finds a place beside a high window whose size is no whole number", () => {
    const result = planPush({
      windows: [{ ...HIGH_SETTINGS, height: 600.4 }],
      targets: ["settings"],
      monitors: [MONITOR],
      body: BODY,
      feet: FEET,
      petFrame: PET_FRAME,
      walkable: WALKABLE,
      pxPerMetre: 157,
      contactHeights: CONTACT_HEIGHTS,
      floorOnly: false,
      clip: "push",
    });
    expect(result).toMatchObject({ side: "left", walk: false });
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
      targets: ["settings"],
      monitors: [left, right],
      body: { x: feet.x - width / 2, y: feet.y - charHpx, width, height: charHpx },
      feet,
      petFrame: { x: 500, y: 680.1, width: 300, height: 400 },
      walkable: [{ left: 0, right: 1620 }],
      pxPerMetre: 200,
      contactHeights: CONTACT_HEIGHTS,
      floorOnly: false,
      clip: "push",
    });
    expect(result).toMatchObject({ side: "left", walk: false });
  });
});
