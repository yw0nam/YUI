import { prefersReducedMotion } from "../../../src/ambient/liveliness/tier1";
import { ledgeSeatX, wallStandX } from "../../../src/ambient/locomotion/climb/climb-geometry";
import {
  FALL_MOTION_ID,
  LAND_MOTION_ID,
  stepFall,
} from "../../../src/ambient/locomotion/fall/faller";
import { MAX_STEP_DT_S } from "../../../src/ambient/locomotion/walk/walker";
import type { ScreenRect } from "../../../src/contract";
import { PERCH_MOTION_ID } from "../../../src/io/window/geometry/perch";
import type { MotionClaim, Renderer } from "../../../src/renderer";
import { easeInOut } from "../../../src/renderer/motion/yaw/body-yaw";
import type { DragLimits } from "../scene/window";
import { avatar } from "./assets";
import type { Box } from "./box";

const SEAT_GLIDE_MS = 300;
/** The browser's top edge sits at this share of her box once she is seated. */
const SEAT_LINE_SHARE = 0.72;

export type Posture = "stand" | "sit" | "fall";
export type Side = "left" | "right";

export interface BodyDeps {
  renderer: Pick<
    Renderer,
    | "onTick"
    | "playMotion"
    | "setPerchTarget"
    | "getCharacterAnchor"
    | "getCharacterWidthPx"
    | "getPerchProbe"
  >;
  box: Box;
  page(): ScreenRect;
  browser(): ScreenRect | null;
  onPosture?(posture: Posture): void;
  /** Switches the browser's drag on while she sits, with the limits her seat allows. */
  draggable?(on: boolean, limits?: DragLimits): void;
  /** Fades her from place to place when she cannot be seen moving. */
  fade?(move: () => void | Promise<void>): Promise<void>;
  reducedMotion?: () => boolean;
}

export interface Body {
  posture(): Posture;
  /** She sits on the browser's top edge where her feet are now. */
  seat(): void;
  /** The browser moved: she rides along with it. */
  browserMoved(): void;
  /** She drops from the browser top to the floor beside it. */
  comeDown(): Promise<void>;
  /** The page or her box has a new size. */
  resized(): void;
  /** Stops a running fall so she lands once the page is laid out again; true when she was falling. */
  freezeFall(): boolean;
}

export function browserSide(browser: ScreenRect, page: ScreenRect, standOff: number): Side | null {
  const fits = (side: Side) => {
    const edgeX = side === "right" ? browser.x + browser.width : browser.x;
    const x = side === "left" ? edgeX - standOff : edgeX + standOff;
    return x >= page.x && x <= page.x + page.width;
  };
  return fits("right") ? "right" : fits("left") ? "left" : null;
}

interface Glide {
  from: number;
  to: number;
  line: number;
  elapsedMs: number;
  off: () => void;
}

export function createBody(deps: BodyDeps): Body {
  const { renderer } = deps;
  const reduced = deps.reducedMotion ?? prefersReducedMotion;
  let posture: Posture = "stand";
  let browserAtSeat: ScreenRect | null = null;
  let sitClaim: MotionClaim | null = null;
  let glide: Glide | null = null;
  let fall: { stop: () => void; hold: () => void } | null = null;

  const setPosture = (next: Posture): void => {
    if (posture === next) return;
    posture = next;
    deps.onPosture?.(next);
  };

  function standOffPx(): number {
    return avatar.climb.wall_offset_frac * (renderer.getPerchProbe()?.charHpx ?? 0);
  }

  function dragLimits(browser: ScreenRect): DragLimits | null {
    const probe = renderer.getPerchProbe();
    const anchor = renderer.getCharacterAnchor();
    if (!probe || !anchor) return null;
    const page = deps.page();
    const rect = deps.box.rect();
    const half = (renderer.getCharacterWidthPx() ?? 0) / 2;
    const seatX = rect.x + probe.seatPx.x - browser.x;
    const headAbove = probe.seatPx.y - anchor.y + probe.charHpx;
    return {
      minX: page.x + half - seatX,
      maxX: page.x + page.width - half - seatX,
      minY: page.y + headAbove,
      maxY: page.y + page.height,
    };
  }

  /** Where she stands on the floor beside the browser: her side first, the left if the right has no room. */
  function standingTarget(browser: ScreenRect) {
    const page = deps.page();
    const probe = renderer.getPerchProbe();
    const anchor = renderer.getCharacterAnchor();
    if (!probe || !anchor) return null;
    const standOff = standOffPx();
    const side = browserSide(browser, page, standOff);
    const edgeX = side === "left" ? browser.x : browser.x + browser.width;
    const raw = wallStandX(edgeX, side ?? "right", standOff);
    const half = (renderer.getCharacterWidthPx() ?? 0) / 2;
    const min = page.x + Math.min(half, page.width / 2);
    const max = page.x + page.width - Math.min(half, page.width / 2);
    const feetX = min <= max ? Math.max(min, Math.min(max, raw)) : page.x + page.width / 2;
    return { x: feetX - anchor.x, y: page.y + page.height - anchor.y, side };
  }

  function stopGlide(): void {
    glide?.off();
    glide = null;
  }

  function enableDrag(browser: ScreenRect): void {
    deps.draggable?.(true, dragLimits(browser) ?? undefined);
  }

  function stepGlide(g: Glide, dt: number): void {
    if (glide !== g) return;
    g.elapsedMs += dt * 1000;
    const share = Math.min(1, g.elapsedMs / SEAT_GLIDE_MS);
    const nextLine = share >= 1 ? g.to : g.from + (g.to - g.from) * share;
    const step = g.line - nextLine;
    const rect = deps.box.rect();
    void deps.box.moveTo(rect.x, rect.y + step);
    renderer.setPerchTarget({ edgeLocalYpx: nextLine });
    g.line = nextLine;
    if (share < 1) return;
    stopGlide();
    const browser = deps.browser();
    if (browser && posture === "sit") enableDrag(browser);
  }

  function seat(): void {
    const browser = deps.browser();
    const probe = renderer.getPerchProbe();
    if (!browser || !probe) return;
    stopGlide();
    sitClaim?.release();
    sitClaim = null;
    browserAtSeat = { ...browser };
    const rect = deps.box.rect();
    const line = browser.y - rect.y;
    const target = SEAT_LINE_SHARE * rect.height;
    const startLine = reduced() ? target : line;
    renderer.setPerchTarget({ edgeLocalYpx: startLine });
    sitClaim = renderer.playMotion({ id: PERCH_MOTION_ID });
    setPosture("sit");
    if (reduced()) {
      if (line !== target) void deps.box.moveTo(rect.x, rect.y + (line - target));
      enableDrag(browser);
      return;
    }
    if (line === target) {
      enableDrag(browser);
      return;
    }
    const g: Glide = { from: line, to: target, line: startLine, elapsedMs: 0, off: () => {} };
    glide = g;
    g.off = renderer.onTick(({ dt }) => stepGlide(g, dt));
  }

  function browserMoved(): void {
    if (posture !== "sit" || !browserAtSeat) return;
    const next = deps.browser();
    if (!next) return;
    const dx = next.x - browserAtSeat.x;
    const dy = next.y - browserAtSeat.y;
    browserAtSeat = { ...next };
    if (dx === 0 && dy === 0) return;
    const rect = deps.box.rect();
    void deps.box.moveTo(rect.x + dx, rect.y + dy);
  }

  function comeDown(): Promise<void> {
    stopGlide();
    const browser = deps.browser();
    renderer.setPerchTarget(null);
    sitClaim?.release();
    sitClaim = null;
    browserAtSeat = null;
    deps.draggable?.(false);
    const target = browser ? standingTarget(browser) : null;
    if (!target) {
      setPosture("stand");
      return Promise.resolve();
    }
    const fadeMove = async () => {
      await deps.box.moveTo(target.x, target.y);
      setPosture("stand");
    };
    if (reduced() || target.side === null) {
      const fade = deps.fade ?? ((move: () => void | Promise<void>) => Promise.resolve(move()));
      return fade(fadeMove);
    }
    setPosture("fall");
    renderer.playMotion({ id: FALL_MOTION_ID });
    const rect = deps.box.rect();
    const state = { y: rect.y, v: 0, toY: target.y };
    const fromX = rect.x;
    const fromY = rect.y;
    return new Promise<void>((resolve) => {
      let off = () => {};
      let ended = false;
      const handle = {
        stop: () => {
          if (ended) return;
          ended = true;
          off();
          if (fall === handle) fall = null;
          resolve();
        },
        hold: () => {
          off();
        },
      };
      fall = handle;
      off = renderer.onTick(({ dt }) => {
        const next = stepFall(state, Math.min(dt, MAX_STEP_DT_S), avatar.fall);
        state.y = next.y;
        state.v = next.v;
        const span = target.y - fromY;
        const share = span === 0 ? 1 : (state.y - fromY) / span;
        const x = fromX + (target.x - fromX) * easeInOut(share);
        void deps.box.moveTo(x, state.y);
        if (!next.landed) return;
        void deps.box.moveTo(target.x, target.y);
        renderer.playMotion({ id: LAND_MOTION_ID });
        setPosture("stand");
        handle.stop();
      });
    });
  }

  function freezeFall(): boolean {
    if (posture !== "fall" || !fall) return false;
    fall.hold();
    return true;
  }

  function resized(): void {
    const browser = deps.browser();
    const page = deps.page();
    if (posture === "fall") {
      const target = browser ? standingTarget(browser) : null;
      fall?.stop();
      if (target) void deps.box.moveTo(target.x, target.y);
      setPosture("stand");
      return;
    }
    if (posture === "sit") {
      if (!browser) return;
      stopGlide();
      const probe = renderer.getPerchProbe();
      const anchor = renderer.getCharacterAnchor();
      const rect = deps.box.rect();
      const target = SEAT_LINE_SHARE * rect.height;
      let x = rect.x;
      if (probe && anchor) {
        const charHpx = probe.charHpx;
        const side = browserSide(browser, page, standOffPx()) ?? "right";
        const edgeX = side === "left" ? browser.x : browser.x + browser.width;
        const walkIn = avatar.climb.ledge_walk_min_frac * charHpx;
        x = ledgeSeatX(edgeX, side, browser.width, charHpx, walkIn) - anchor.x;
      }
      void deps.box.moveTo(x, browser.y - target);
      renderer.setPerchTarget({ edgeLocalYpx: target });
      browserAtSeat = { ...browser };
      enableDrag(browser);
      return;
    }
    const standing = browser ? standingTarget(browser) : null;
    if (standing) {
      void deps.box.moveTo(standing.x, standing.y);
      return;
    }
    const anchor = renderer.getCharacterAnchor();
    if (!anchor) return;
    const half = (renderer.getCharacterWidthPx() ?? 0) / 2;
    const min = page.x + Math.min(half, page.width / 2);
    const max = page.x + page.width - Math.min(half, page.width / 2);
    const rect = deps.box.rect();
    const feetX = rect.x + anchor.x;
    const nextX = min <= max ? Math.max(min, Math.min(max, feetX)) : page.x + page.width / 2;
    void deps.box.moveTo(nextX - anchor.x, page.y + page.height - anchor.y);
  }

  return {
    posture: () => posture,
    seat,
    browserMoved,
    comeDown,
    resized,
    freezeFall,
  };
}
