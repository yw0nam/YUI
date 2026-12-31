import { prefersReducedMotion } from "../../../src/ambient/liveliness/tier1";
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
import { type Places, placesAt } from "./place";

/** Her hair stands this share of her height above the head the renderer measures. */
const HAIR_SHARE = 0.17;
/** The app's own span for taking a seat. */
const SEAT_GLIDE_MS = 500;
/** The browser's top edge sits at this share of her box once she is seated. */
const SEAT_LINE_SHARE = 0.72;

export type Posture = "stand" | "sit" | "fall";

export interface BodyDeps {
  renderer: Pick<
    Renderer,
    "onTick" | "playMotion" | "setPerchTarget" | "getCharacterAnchor" | "getPerchProbe"
  >;
  box: Box;
  page(): ScreenRect;
  browser(): ScreenRect | null;
  onPosture?(posture: Posture): void;
  /** Switches the browser's drag on while she sits, with the limits her seat allows. */
  draggable?(on: boolean, limits?: DragLimits): void;
  /** Fades her from place to place when she cannot be seen moving. */
  fade?(move: () => void | Promise<void>): Promise<void>;
  /** Where her feet stand on the page while there is no browser. */
  arrivalX(): number;
  reducedMotion?: () => boolean;
}

export interface Body {
  posture(): Posture;
  /** Her places at the browser as it is now, while her canvas is not parked; first asked while she stands. */
  places(): Places | null;
  /** She sits on the browser's top edge where her feet are now; settles when she has sat down. */
  seat(): Promise<void>;
  /** The browser moved: she rides along with it. */
  browserMoved(): void;
  /** She drops from the browser top to the floor beside it. */
  comeDown(): Promise<void>;
  /** The page or her box has a new size. */
  resized(): void;
}

/** Her box and the line her hips are held on, on their way to the seat. */
interface Glide {
  fromY: number;
  toY: number;
  fromLine: number;
  toLine: number;
  elapsedMs: number;
  end: () => void;
}

export function createBody(deps: BodyDeps): Body {
  const { renderer } = deps;
  const reduced = deps.reducedMotion ?? prefersReducedMotion;
  let posture: Posture = "stand";
  let browserAtSeat: ScreenRect | null = null;
  /** Her standing height by her box's. */
  let standing: number | null = null;
  let sitClaim: MotionClaim | null = null;
  let glide: Glide | null = null;
  let fall: { stop: () => void } | null = null;

  const setPosture = (next: Posture): void => {
    if (posture === next) return;
    posture = next;
    deps.onPosture?.(next);
  };

  /** The browser and she on it stay whole on the page. */
  function dragLimits(browser: ScreenRect): DragLimits | null {
    const probe = renderer.getPerchProbe();
    const anchor = renderer.getCharacterAnchor();
    if (!probe || !anchor) return null;
    const page = deps.page();
    const hair = HAIR_SHARE * (tall() ?? 0);
    const minY = page.y + probe.seatPx.y - anchor.y + probe.charHpx + hair;
    return {
      minX: page.x,
      maxX: Math.max(page.x, page.x + page.width - browser.width),
      minY,
      maxY: Math.max(minY, page.y + page.height - browser.height),
    };
  }

  /** Her standing height; measured once, as every other pose measures less. */
  function tall(): number | null {
    const { height } = deps.box.rect();
    if (standing === null) {
      const probe = renderer.getPerchProbe();
      if (!probe) return null;
      standing = probe.charHpx / height;
    }
    return standing * height;
  }

  function places(): Places | null {
    const browser = deps.browser();
    const anchor = renderer.getCharacterAnchor();
    const height = tall();
    if (!browser || !anchor || height === null) return null;
    return placesAt(browser, deps.page(), anchor, height);
  }

  /** Where her box stands on the floor beside the browser. */
  function standingTarget() {
    const page = deps.page();
    const at = places();
    if (!at) return null;
    const { anchor, wallFeetX, side } = at;
    return { x: wallFeetX - anchor.x, y: page.y + page.height - anchor.y, side };
  }

  function arrival() {
    const page = deps.page();
    const anchor = renderer.getCharacterAnchor();
    return anchor && { x: deps.arrivalX() - anchor.x, y: page.y + page.height - anchor.y };
  }

  function stopGlide(): void {
    glide?.end();
    glide = null;
  }

  function enableDrag(browser: ScreenRect): void {
    deps.draggable?.(true, dragLimits(browser) ?? undefined);
  }

  function stepGlide(g: Glide, dt: number): void {
    if (glide !== g) return;
    g.elapsedMs += dt * 1000;
    const share = easeInOut(g.elapsedMs / SEAT_GLIDE_MS);
    void deps.box.moveTo(deps.box.rect().x, g.fromY + (g.toY - g.fromY) * share);
    renderer.setPerchTarget({ edgeLocalYpx: g.fromLine + (g.toLine - g.fromLine) * share });
    if (share < 1) return;
    stopGlide();
    const browser = deps.browser();
    if (browser && posture === "sit") enableDrag(browser);
  }

  async function seat(): Promise<void> {
    const browser = deps.browser();
    const probe = renderer.getPerchProbe();
    if (!browser || !probe || tall() === null) return;
    stopGlide();
    browserAtSeat = { ...browser };
    const rect = deps.box.rect();
    const toLine = SEAT_LINE_SHARE * rect.height;
    const toY = browser.y - toLine;
    const hipsLine = deps.box.canvas().y + probe.seatPx.y - rect.y;
    const fromLine = reduced() ? toLine : hipsLine;
    renderer.setPerchTarget({ edgeLocalYpx: fromLine });
    sitClaim = renderer.playMotion({ id: PERCH_MOTION_ID });
    setPosture("sit");
    if (reduced()) {
      void deps.box.moveTo(rect.x, toY);
      enableDrag(browser);
      return;
    }
    await new Promise<void>((resolve) => {
      const g: Glide = { fromY: rect.y, toY, fromLine, toLine, elapsedMs: 0, end: resolve };
      glide = g;
      const off = renderer.onTick(({ dt }) => stepGlide(g, dt));
      g.end = () => {
        off();
        resolve();
      };
    });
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
    renderer.setPerchTarget(null);
    sitClaim?.release();
    sitClaim = null;
    browserAtSeat = null;
    deps.draggable?.(false);
    const target = standingTarget();
    if (!target) {
      setPosture("stand");
      return Promise.resolve();
    }
    const fadeMove = async () => {
      const { x, y } = standingTarget() ?? target;
      await deps.box.moveTo(x, y);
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

  function resized(): void {
    const browser = deps.browser();
    if (posture === "sit") {
      const at = places();
      if (!browser || !at) return;
      stopGlide();
      const line = SEAT_LINE_SHARE * deps.box.rect().height;
      void deps.box.moveTo(at.seatFeetX - at.anchor.x, browser.y - line);
      renderer.setPerchTarget({ edgeLocalYpx: line });
      browserAtSeat = { ...browser };
      enableDrag(browser);
      return;
    }
    fall?.stop();
    const target = browser ? standingTarget() : arrival();
    if (target) void deps.box.moveTo(target.x, target.y);
    setPosture("stand");
  }

  return {
    posture: () => posture,
    places,
    seat,
    browserMoved,
    comeDown,
    resized,
  };
}
