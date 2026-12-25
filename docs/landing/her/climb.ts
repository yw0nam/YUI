import { prefersReducedMotion } from "../../../src/ambient/liveliness/tier1";
import { ledgeSeatX, wallStandX } from "../../../src/ambient/locomotion/climb/climb-geometry";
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
import { avatar } from "./assets";
import { type Body, browserSide } from "./body";
import type { Box } from "./box";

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
    | "getPerchProbe"
    | "getCharacterAnchor"
    | "getCharacterWidthPx"
    | "setBodyYaw"
    | "setViewWindow"
  >;
  box: Box;
  page(): ScreenRect;
  browser(): ScreenRect | null;
  body: Pick<Body, "seat">;
  fade?(move: () => void | Promise<void>): Promise<void>;
  reducedMotion?: () => boolean;
}

export interface Climb {
  /** Climbs the browser's side and sits on its top edge. */
  climb(): Promise<void>;
  /** Ends a running climb and unparks her; true when one was running. The climb finishes when `seat` runs. */
  end(): Promise<boolean>;
  /** Seats her on the browser as it is now, at her box's current size. */
  seat(): Promise<void>;
}

interface ActiveClimb {
  end(): Promise<boolean>;
  seat(): Promise<void>;
}

interface Geometry {
  anchor: { x: number; y: number };
  side: "left" | "right" | null;
  edgeX: number;
  wallFeetX: number;
  seatFeetX: number;
  topY: number;
  floor: number;
}

export function createClimb(deps: ClimbDeps): Climb {
  const { renderer } = deps;
  const reduced = deps.reducedMotion ?? prefersReducedMotion;
  let active: ActiveClimb | null = null;

  function geometry(): Geometry | null {
    const browser = deps.browser();
    const probe = renderer.getPerchProbe();
    const anchor = renderer.getCharacterAnchor();
    if (!browser || !probe || !anchor) return null;
    const page = deps.page();
    const charHpx = probe.charHpx;
    const standOff = avatar.climb.wall_offset_frac * charHpx;
    const side = browserSide(browser, page, standOff);
    const edgeX = side === "left" ? browser.x : browser.x + browser.width;
    const wallX = wallStandX(edgeX, side ?? "right", standOff);
    const half = (renderer.getCharacterWidthPx() ?? 0) / 2;
    const min = page.x + Math.min(half, page.width / 2);
    const max = page.x + page.width - Math.min(half, page.width / 2);
    const clampFeet = (x: number) =>
      min <= max ? Math.max(min, Math.min(max, x)) : page.x + page.width / 2;
    const walkIn = avatar.climb.ledge_walk_min_frac * charHpx;
    return {
      anchor,
      side,
      edgeX,
      wallFeetX: clampFeet(wallX),
      seatFeetX: clampFeet(ledgeSeatX(edgeX, side ?? "right", browser.width, charHpx, walkIn)),
      topY: browser.y,
      floor: page.y + page.height,
    };
  }

  async function placeSeated(geo: Geometry): Promise<void> {
    await deps.box.moveTo(geo.seatFeetX - geo.anchor.x, geo.topY - geo.anchor.y);
    deps.body.seat();
  }

  async function climb(): Promise<void> {
    const geo = geometry();
    if (!geo) return;
    if (reduced() || geo.side === null) {
      const fade = deps.fade ?? ((move: () => void | Promise<void>) => Promise.resolve(move()));
      await fade(() => placeSeated(geo));
      return;
    }
    const pxPerMetre = renderer.getPxPerMetre();
    const rise = geo.floor - geo.topY;
    await renderer.preloadMotion(CLIMB_UP_MOTION_ID);
    await renderer.preloadMotion(CLIMB_UP_DONE_MOTION_ID);
    await renderer.preloadMotion(WALK_MOTION_ID);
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
      await placeSeated(geometry() ?? geo);
      return;
    }

    let stopReason: "resize" | null = null;
    let stopLegs = () => {};
    let endedResolve = () => {};
    let seatRequest = () => {};
    let finishClimb = () => {};
    const ended = new Promise<void>((resolve) => {
      endedResolve = resolve;
    });
    const seatReady = new Promise<void>((resolve) => {
      seatRequest = resolve;
    });
    const runDone = new Promise<void>((resolve) => {
      finishClimb = resolve;
    });
    const handle: ActiveClimb = {
      async end() {
        if (!active || active !== handle) return false;
        stopReason = "resize";
        stopLegs();
        await ended;
        return true;
      },
      async seat() {
        if (active === handle && stopReason === "resize") {
          seatRequest();
          await runDone;
          return;
        }
        const current = geometry();
        if (current) await placeSeated(current);
      },
    };
    active = handle;
    const runner = createLegRunner({ renderer });
    stopLegs = () => runner.finish("lost");
    const off = renderer.onTick(({ dt }) => runner.step(dt));
    try {
      const finish = async (): Promise<void> => {
        off();
        runner.releaseClaim({ loopingOnly: true });
        renderer.setBodyYaw(0, CLIMB_YAW_EASE_MS);
        deps.box.unpark();
        if (stopReason === "resize") {
          endedResolve();
          await seatReady;
        }
        await placeSeated(geometry() ?? geo);
        finishClimb();
      };
      const startX = geo.wallFeetX - geo.anchor.x;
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
      if (stopReason) {
        await finish();
        return;
      }
      renderer.setBodyYaw(geo.side === "left" ? CLIMB_YAW_RAD : -CLIMB_YAW_RAD, CLIMB_YAW_EASE_MS);

      const loop = await runner.run({
        win: deps.box,
        fromX: startX,
        toX: startX,
        fromY: startY,
        toY: startY - (rise - pullPx),
        motionId: CLIMB_UP_MOTION_ID,
        phase: "climb_up",
        pxPerMetre,
        linearS: null,
        curveY: true,
        oneshot: false,
        handoffS: 0,
      });
      if (loop !== "done" || stopReason) {
        await finish();
        return;
      }

      const pull = await runner.run({
        win: deps.box,
        fromX: startX,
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
      if (pull !== "done" || stopReason) {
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
        if (walk !== "done" || stopReason) {
          await finish();
          return;
        }
      }
      await finish();
    } finally {
      deps.box.unpark();
      if (active === handle) active = null;
    }
  }

  return {
    climb,
    async end() {
      return active ? active.end() : false;
    },
    async seat() {
      if (active) await active.seat();
      else {
        const geo = geometry();
        if (geo) await placeSeated(geo);
      }
    },
  };
}
