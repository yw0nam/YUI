import { prefersReducedMotion } from "../../../src/ambient/liveliness/tier1";
import { CLIMB_YAW_EASE_MS } from "../../../src/ambient/locomotion/climb/climb-run";
import {
  CLIMB_UP_DONE_MOTION_ID,
  CLIMB_UP_MOTION_ID,
  CLIMB_YAW_RAD,
  PULL_HANDOFF_S,
} from "../../../src/ambient/locomotion/climb/climb-sequences";
import { createLegRunner } from "../../../src/ambient/locomotion/clip-leg";
import {
  MAX_STEP_DT_S,
  WALK_MOTION_ID,
  walkSpeedPxPerSec,
} from "../../../src/ambient/locomotion/walk/walker";
import type { ScreenRect } from "../../../src/contract";
import type { Renderer } from "../../../src/renderer";
import type { Body } from "./body";
import type { Box } from "./box";
import type { Places } from "./place";

export interface ClimbDeps {
  renderer: Pick<
    Renderer,
    | "onTick"
    | "playMotion"
    | "getCurrentMotion"
    | "getCurrentMotionTime"
    | "getMotionDuration"
    | "getMotionTravelY"
    | "getMotionTravelAt"
    | "preloadMotion"
    | "getPxPerMetre"
    | "setBodyYaw"
    | "setViewWindow"
  >;
  box: Box;
  page(): ScreenRect;
  browser(): ScreenRect | null;
  body: Pick<Body, "places" | "seat">;
  fade?(move: () => void | Promise<void>): Promise<void>;
  reducedMotion?: () => boolean;
}

export interface Climb {
  /** Climbs the browser's side and sits on its top edge; settles when she has sat down. */
  climb(): Promise<void>;
  /** Cuts a running climb short as the page changes; settles when her canvas is hers again. */
  end(): Promise<void>;
  /** Seats her on the browser as it is now after `end`; false when no climb waits for it. */
  seat(): Promise<boolean>;
}

/** The share of her way to the wall she moves in for the climb, so that her hands are on it. */
const GRIP = 0.65;

type Geometry = Places & { topY: number; floor: number };

function signal() {
  let give = () => {};
  const given = new Promise<void>((resolve) => {
    give = resolve;
  });
  return { give, given };
}

export function createClimb(deps: ClimbDeps): Climb {
  const { renderer } = deps;
  const reduced = deps.reducedMotion ?? prefersReducedMotion;
  let active: Pick<Climb, "end" | "seat"> | null = null;

  function geometry(): Geometry | null {
    const browser = deps.browser();
    const page = deps.page();
    const at = deps.body.places();
    return browser && at && { ...at, topY: browser.y, floor: page.y + page.height };
  }

  let sat: Promise<void> = Promise.resolve();
  async function placeSeated(geo: Geometry): Promise<void> {
    await deps.box.moveTo(geo.seatFeetX - geo.anchor.x, geo.topY - geo.anchor.y);
    sat = deps.body.seat();
  }

  async function climbUp(): Promise<void> {
    const first = geometry();
    if (!first) return;
    if (reduced() || first.side === null) {
      const fade = deps.fade ?? ((move: () => void | Promise<void>) => Promise.resolve(move()));
      await fade(() => placeSeated(geometry() ?? first));
      return;
    }
    const pxPerMetre = renderer.getPxPerMetre();
    await renderer.preloadMotion(CLIMB_UP_MOTION_ID);
    await renderer.preloadMotion(CLIMB_UP_DONE_MOTION_ID);
    await renderer.preloadMotion(WALK_MOTION_ID);
    const geo = geometry() ?? first;
    const rise = geo.floor - geo.topY;
    const pullTravel = renderer.getMotionTravelY(CLIMB_UP_DONE_MOTION_ID);
    const pullSeconds = renderer.getMotionDuration(CLIMB_UP_DONE_MOTION_ID);
    if (
      pxPerMetre === null ||
      !(pxPerMetre > 0) ||
      pullTravel === null ||
      pullSeconds === null ||
      !(pullSeconds > 0) ||
      rise <= 0
    ) {
      await placeSeated(geo);
      return;
    }

    let cut = false;
    const unparked = signal();
    const laidOut = signal();
    const over = signal();
    const runner = createLegRunner({ renderer });
    const handle: typeof active = {
      async end() {
        cut = true;
        runner.finish("lost");
        await unparked.given;
      },
      async seat() {
        laidOut.give();
        await over.given;
        return true;
      },
    };
    active = handle;
    const off = renderer.onTick(({ dt }) => runner.step(dt));
    try {
      const finish = async (): Promise<void> => {
        off();
        runner.releaseClaim({ loopingOnly: true });
        renderer.setBodyYaw(0, CLIMB_YAW_EASE_MS);
        if (cut) {
          deps.box.unpark();
          unparked.give();
          await laidOut.given;
        }
        await placeSeated((cut && geometry()) || geo);
      };
      const startX = geo.wallFeetX - geo.anchor.x;
      const gripX = startX + GRIP * (geo.edgeX - geo.wallFeetX);
      const startY = geo.floor - geo.anchor.y;
      const cornerX = geo.edgeX - geo.anchor.x;
      const seatX = geo.seatFeetX - geo.anchor.x;
      const endY = geo.topY - geo.anchor.y;
      const pullPx = Math.min(rise, Math.abs(pullTravel) * pxPerMetre);
      const rect = deps.box.rect();
      const page = deps.page();
      const left = Math.max(page.x, Math.min(startX, seatX) - 0.6 * rect.width);
      const top = Math.max(page.y, Math.min(startY, endY));
      deps.box.park(
        {
          x: left,
          y: top,
          width: Math.min(page.x + page.width, Math.max(startX, seatX) + 1.6 * rect.width) - left,
          height: Math.min(page.y + page.height, Math.max(startY, endY) + rect.height) - top,
        },
        renderer,
      );
      await deps.box.moveTo(startX, startY);
      if (cut) {
        await finish();
        return;
      }
      renderer.setBodyYaw(geo.side === "left" ? CLIMB_YAW_RAD : -CLIMB_YAW_RAD, CLIMB_YAW_EASE_MS);

      const loop = await runner.run({
        win: deps.box,
        fromX: startX,
        toX: gripX,
        fromY: startY,
        toY: startY - (rise - pullPx),
        motionId: CLIMB_UP_MOTION_ID,
        phase: "climb_up",
        pxPerMetre,
        linearS: CLIMB_YAW_EASE_MS / 1000,
        curveY: true,
        oneshot: false,
        handoffS: 0,
      });
      if (loop !== "done" || cut) {
        await finish();
        return;
      }

      const pull = await runner.run({
        win: deps.box,
        fromX: gripX,
        toX: cornerX,
        fromY: startY - (rise - pullPx),
        toY: startY - rise,
        motionId: CLIMB_UP_DONE_MOTION_ID,
        phase: "pull_over",
        pxPerMetre,
        linearS: Math.max(pullSeconds - PULL_HANDOFF_S, MAX_STEP_DT_S),
        curveY: true,
        oneshot: true,
        handoffS: PULL_HANDOFF_S,
      });
      if (pull !== "done" || cut) {
        await finish();
        return;
      }

      const walkDistance = Math.abs(seatX - cornerX);
      if (walkDistance > 0) {
        const cycleS = renderer.getMotionDuration(WALK_MOTION_ID);
        const speed = cycleS && cycleS > 0 ? walkSpeedPxPerSec(pxPerMetre, cycleS) : null;
        const walk = await runner.run({
          win: deps.box,
          fromX: cornerX,
          toX: seatX,
          fromY: geo.topY - geo.anchor.y,
          toY: geo.topY - geo.anchor.y,
          motionId: WALK_MOTION_ID,
          phase: "walk_in",
          pxPerMetre,
          linearS: speed ? Math.max(walkDistance / speed, MAX_STEP_DT_S) : MAX_STEP_DT_S,
          curveY: false,
          oneshot: false,
          handoffS: 0,
        });
        if (walk !== "done" || cut) {
          await finish();
          return;
        }
      }
      await finish();
    } finally {
      deps.box.unpark();
      if (active === handle) active = null;
      unparked.give();
      over.give();
    }
  }

  return {
    async climb() {
      await climbUp();
      await sat;
    },
    end: async () => active?.end(),
    seat: async () => active?.seat() ?? false,
  };
}
