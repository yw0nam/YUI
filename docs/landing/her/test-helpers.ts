import type { ScreenRect } from "../../../src/contract";
import type { MotionClaim, TickContext } from "../../../src/renderer";
import type { DragLimits } from "../scene/window";
import { type Body, createBody, type Posture } from "./body";
import { createBox } from "./box";
import { type Climb, createClimb } from "./climb";

export const PAGE: ScreenRect = { x: 0, y: 0, width: 1200, height: 900 };
export const BROWSER: ScreenRect = { x: 300, y: 560, width: 600, height: 300 };
export const FEET = { x: 200, y: 580 };
export const SEAT = { x: 200, y: 400 };
export const CHAR_HEIGHT = 560;
/** Seated, her feet hang below the edge and the probe measures less. */
const SEATED_HEIGHT = 280;
export const CHAR_WIDTH = 160;
export const STAND_OFF = 0.17 * CHAR_HEIGHT;
export const WALL_X = BROWSER.x + BROWSER.width + STAND_OFF - FEET.x;
const WALL_Y = PAGE.height - FEET.y;
const BOX_SIZE = { width: 400, height: 600 };

interface Clip {
  duration: number;
  travelY: number;
  loop: boolean;
}

const CLIPS: Record<string, Clip> = {
  climb_up: { duration: 2, travelY: 4, loop: true },
  climb_up_done: { duration: 2, travelY: 1, loop: false },
  walk: { duration: 1, travelY: 0, loop: true },
  falling: { duration: 1, travelY: 0, loop: true },
  landing: { duration: 1, travelY: 0, loop: false },
};

export const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export function createHarness(
  opts: { page?: ScreenRect; browser?: ScreenRect | null; reducedMotion?: boolean } = {},
) {
  const element = document.createElement("div");
  document.body.appendChild(element);
  const box = createBox(element, { x: WALL_X, y: WALL_Y, ...BOX_SIZE });
  let pageRect: ScreenRect = { ...(opts.page ?? PAGE) };
  let browserRect: ScreenRect | null =
    opts.browser === null ? null : { ...(opts.browser ?? BROWSER) };
  const postures: Posture[] = [];
  const motions: string[] = [];
  const released: string[] = [];
  const yaws: Array<{ rad: number; ms: number }> = [];
  const draggableCalls: Array<DragLimits | null> = [];
  const tickers = new Set<(ctx: TickContext) => void>();
  let perch: { edgeLocalYpx: number } | null = null;
  let current = "idle";
  let playhead = 0;
  let active: { active: boolean } | null = null;
  let fadeCalls = 0;
  /** Her pose follows her clip on the next frame. */
  let seatedPose = false;
  let view = { x: 0, y: 0 };
  /** The renderer measures her in canvas px, so a view window moves her points with it. */
  const inCanvas = (point: { x: number; y: number }) => ({
    x: view.x + point.x,
    y: view.y + point.y,
  });

  const renderer = {
    onTick(fn: (ctx: TickContext) => void) {
      tickers.add(fn);
      return () => {
        tickers.delete(fn);
      };
    },
    playMotion(signal: { id?: string } | null): MotionClaim | null {
      if (!signal) {
        if (active) active.active = false;
        active = null;
        current = "idle";
        return null;
      }
      if (active) active.active = false;
      const state = { active: true };
      active = state;
      current = signal.id ?? "idle";
      playhead = 0;
      motions.push(current);
      return {
        id: current,
        isActive: () => state.active,
        release: () => {
          if (!state.active) return false;
          state.active = false;
          released.push(signal.id ?? "idle");
          if (current === signal.id) current = "idle";
          return true;
        },
      };
    },
    getCurrentMotion: () =>
      current === "idle"
        ? { id: "idle", vrma_path: "", kind: "ambient" as const, transient: false }
        : { id: current, vrma_path: "", kind: "reactive" as const, transient: false },
    getCurrentMotionTime: () => (current === "idle" ? null : playhead),
    getMotionDuration: (id: string) => CLIPS[id]?.duration ?? null,
    getMotionTravelY: (id: string) => CLIPS[id]?.travelY ?? null,
    getMotionTravelAt: (id: string, t: number) => {
      const clip = CLIPS[id];
      return clip ? clip.travelY * Math.min(1, t / clip.duration) : null;
    },
    preloadMotion: async () => {},
    getPxPerMetre: () => 100,
    setBodyYaw: (rad: number, ms: number) => {
      yaws.push({ rad, ms });
    },
    setViewWindow: (next: { x: number; y: number; width: number; height: number } | null) => {
      view = next ?? { x: 0, y: 0 };
    },
    getCharacterAnchor: () => inCanvas(FEET),
    getCharacterWidthPx: () => CHAR_WIDTH,
    getPerchProbe: () => ({
      seatPx: inCanvas(SEAT),
      charHpx: seatedPose ? SEATED_HEIGHT : CHAR_HEIGHT,
    }),
    setPerchTarget: (target: { edgeLocalYpx: number } | null) => {
      perch = target ? { edgeLocalYpx: target.edgeLocalYpx } : null;
    },
  };

  const fade = async (move: () => void | Promise<void>) => {
    fadeCalls += 1;
    await move();
  };
  const body: Body = createBody({
    renderer,
    box,
    page: () => ({ ...pageRect }),
    browser: () => (browserRect ? { ...browserRect } : null),
    onPosture: (posture) => postures.push(posture),
    draggable: (on, limits) => draggableCalls.push(on ? (limits ?? null) : null),
    fade,
    arrivalX: () => pageRect.width / 2,
    reducedMotion: () => opts.reducedMotion ?? false,
  });
  const climb: Climb = createClimb({
    renderer,
    box,
    page: () => ({ ...pageRect }),
    browser: () => (browserRect ? { ...browserRect } : null),
    body,
    fade,
    refitted: async () => {},
    reducedMotion: () => opts.reducedMotion ?? false,
  });

  function tick(dt: number): void {
    seatedPose = current === "window_sit";
    if (current !== "idle") {
      playhead += dt;
      const clip = CLIPS[current];
      if (clip?.loop && playhead >= clip.duration) playhead -= clip.duration;
    }
    for (const fn of [...tickers]) fn({ dt, elapsed: 0, vrm: null as never });
  }

  /** Half a second: her seat glide is over. */
  function settle(): void {
    for (let i = 0; i < 5; i++) tick(0.1);
  }

  return {
    body,
    climb,
    box,
    element,
    postures,
    motions,
    released,
    yaws,
    draggableCalls,
    perch: () => perch,
    browser: () => browserRect,
    page: () => ({ ...pageRect }),
    current: () => current,
    fades: () => fadeCalls,
    seatOnTop(): void {
      box.setFrame({ x: 420, y: BROWSER.y - FEET.y, ...BOX_SIZE });
      body.seat();
      settle();
    },
    settle,
    moveBrowser(dx: number, dy: number): void {
      if (!browserRect) return;
      browserRect = { ...browserRect, x: browserRect.x + dx, y: browserRect.y + dy };
    },
    setPage(next: Partial<ScreenRect>): void {
      pageRect = { ...pageRect, ...next };
    },
    tick,
    async tickUntil(done: () => boolean, max = 400): Promise<void> {
      for (let i = 0; i < max && !done(); i++) {
        tick(0.1);
        await flush();
      }
    },
  };
}
