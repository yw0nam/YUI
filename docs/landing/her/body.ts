import { prefersReducedMotion } from "../../../src/ambient/liveliness/tier1";
import { createFaller } from "../../../src/ambient/locomotion/fall/faller";
import type { ScreenPoint, ScreenRect, WindowRect } from "../../../src/contract";
import { createFootprintReader } from "../../../src/io/window/geometry/footprint";
import type { MotionClaim, Renderer } from "../../../src/renderer";
import { inCatchZone } from "../../../src/renderer/geometry/probe/perch-geometry";
import { avatar } from "./assets";
import type { Box } from "./box";

export type Posture = "stand" | "drag" | "fall" | "sit";

export interface BodyDeps {
  renderer: Pick<
    Renderer,
    | "onTick"
    | "playMotion"
    | "getCurrentMotion"
    | "getCharacterAnchor"
    | "getCharacterWidthPx"
    | "getPerchProbe"
    | "setPerchTarget"
  >;
  box: Box;
  page(): ScreenRect;
  terminal(): ScreenRect | null;
  onPosture(posture: Posture): void;
  reducedMotion?: () => boolean;
}

export interface Body {
  posture(): Posture;
  grab(at: ScreenPoint): void;
  dragTo(at: ScreenPoint): void;
  release(): void;
  /** Seats her at page x on the terminal without a drag, for the keyboard. */
  seat(x: number): void;
  /** Called in the terminal's own move event: she goes along in the same frame. */
  terminalMoved(): void;
  /** The page or her box has a new size. */
  resized(): void;
}

const terminalWindow = (rect: ScreenRect): WindowRect => ({
  ...rect,
  name: null,
  ownerName: null,
  pid: 0,
  windowNumber: 1,
  threadsWindow: false,
});

const SEAT_GLIDE_MS = 300;

interface Glide {
  from: number;
  to: number;
  line: number;
  elapsedMs: number;
  off: () => void;
}

export function createBody(deps: BodyDeps): Body {
  const { renderer } = deps;
  let posture: Posture = "stand";
  let dragOffset: ScreenPoint = { x: 0, y: 0 };
  let dragClaim: MotionClaim | null = null;
  let sitClaim: MotionClaim | null = null;
  let terminalAtSeat: ScreenRect | null = null;
  let glide: Glide | null = null;

  const setPosture = (next: Posture): void => {
    if (posture === next) return;
    posture = next;
    deps.onPosture(next);
  };

  const endDrag = (): void => {
    dragClaim?.release();
    dragClaim = null;
  };

  const stopGlide = (): void => {
    glide?.off();
    glide = null;
  };

  const unseat = (): void => {
    stopGlide();
    renderer.setPerchTarget(null);
    sitClaim?.release();
    sitClaim = null;
    terminalAtSeat = null;
  };

  const footprint = createFootprintReader({
    renderer,
    contentOrigin: async () => {
      const rect = deps.box.rect();
      return { x: rect.x, y: rect.y };
    },
  });

  const faller = createFaller({
    renderer,
    getWindow: () => deps.box,
    footprint,
    listMonitors: async () => {
      const page = deps.page();
      return [{ bounds: page, workArea: page, scaleFactor: 1 }];
    },
    listWindows: async () => {
      const terminal = deps.terminal();
      return terminal ? [terminalWindow(terminal)] : [];
    },
    getConfig: () => avatar.fall,
    getFloorTolerancePx: () => avatar.walk.floor_tolerance_px,
    ...(deps.reducedMotion ? { reducedMotion: deps.reducedMotion } : {}),
    onStart: () => setPosture("fall"),
    onLand: (landing) => {
      if (landing.surface.kind === "window") seatHere();
      else setPosture("stand");
    },
    onCue: () => {},
    onEnd: () => {},
  });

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
    if (share >= 1) stopGlide();
  }

  function seat(x: number): void {
    const term = deps.terminal();
    if (!term) return;
    // Also runs from the faller's landing, where cancel is a no-op.
    faller.cancel();
    stopGlide();
    endDrag();
    const rect = deps.box.rect();
    const seatLocalX = renderer.getPerchProbe()?.seatPx.x ?? rect.width / 2;
    const line = term.y - rect.y;
    const target = 0.72 * rect.height;
    const reduced = (deps.reducedMotion ?? prefersReducedMotion)();
    const boxX = x - seatLocalX;
    const boxY = reduced ? rect.y + (line - target) : rect.y;
    const startLine = reduced ? target : line;
    if (boxX !== rect.x || boxY !== rect.y) void deps.box.moveTo(boxX, boxY);
    renderer.setPerchTarget({ edgeLocalYpx: startLine });
    sitClaim = renderer.playMotion({ id: "window_sit" });
    terminalAtSeat = { ...term };
    setPosture("sit");
    if (reduced || startLine === target) return;
    const g: Glide = {
      from: startLine,
      to: target,
      line: startLine,
      elapsedMs: 0,
      off: () => {},
    };
    glide = g;
    g.off = renderer.onTick(({ dt }) => stepGlide(g, dt));
  }

  function seatHere(): void {
    const rect = deps.box.rect();
    const probe = renderer.getPerchProbe();
    seat(rect.x + (probe?.seatPx.x ?? rect.width / 2));
  }

  function drop(): void {
    stopGlide();
    endDrag();
    bringIntoPage();
    void faller.drop().then((settled) => {
      if (settled && posture !== "sit") setPosture("stand");
    });
  }

  function grab(at: ScreenPoint): void {
    const rect = deps.box.rect();
    dragOffset = { x: at.x - rect.x, y: at.y - rect.y };
    faller.cancel();
    if (posture === "sit") unseat();
    endDrag();
    dragClaim = renderer.playMotion({ id: "drag" });
    setPosture("drag");
  }

  function dragTo(at: ScreenPoint): void {
    const x = at.x - dragOffset.x;
    let y = at.y - dragOffset.y;
    const anchor = renderer.getCharacterAnchor();
    if (anchor) {
      const floor = deps.page().y + deps.page().height;
      const maxY = floor - anchor.y;
      if (y > maxY) y = maxY;
    }
    void deps.box.moveTo(x, y);
  }

  function release(): void {
    const term = deps.terminal();
    const probe = renderer.getPerchProbe();
    const rect = deps.box.rect();
    if (
      term &&
      probe &&
      inCatchZone({ x: rect.x + probe.seatPx.x, y: rect.y + probe.seatPx.y }, term, probe.charHpx)
    ) {
      seat(rect.x + probe.seatPx.x);
      return;
    }
    drop();
  }

  function bringIntoPage(): void {
    const page = deps.page();
    const rect = deps.box.rect();
    const anchor = renderer.getCharacterAnchor();
    if (!anchor) return;
    const feetX = rect.x + anchor.x;
    const feetY = rect.y + anchor.y;
    const width = renderer.getCharacterWidthPx();
    const half = width === null ? 0 : width / 2;
    const minX = page.x + half;
    const maxX = page.x + page.width - Math.max(half, 1);
    const clampedX =
      minX <= maxX ? Math.max(minX, Math.min(feetX, maxX)) : page.x + Math.max(0, page.width / 2);
    const clampedY = Math.max(page.y, Math.min(feetY, page.y + page.height - 1));
    if (clampedX === feetX && clampedY === feetY) return;
    void deps.box.moveTo(rect.x + (clampedX - feetX), rect.y + (clampedY - feetY));
  }

  function terminalMoved(): void {
    if (posture !== "sit" || !terminalAtSeat) return;
    const term = deps.terminal();
    if (!term) return;
    const dx = term.x - terminalAtSeat.x;
    const dy = term.y - terminalAtSeat.y;
    terminalAtSeat = { ...term };
    if (dx === 0 && dy === 0) return;
    const rect = deps.box.rect();
    void deps.box.moveTo(rect.x + dx, rect.y + dy);
    const moved = deps.box.rect();
    const probe = renderer.getPerchProbe();
    const page = deps.page();
    const seatX = moved.x + (probe?.seatPx.x ?? moved.width / 2);
    if (
      seatX < page.x ||
      seatX > page.x + page.width ||
      term.y < page.y ||
      term.y > page.y + page.height
    ) {
      unseat();
      drop();
    }
  }

  function resized(): void {
    stopGlide();
    if (posture === "sit") {
      const term = deps.terminal();
      if (!term) return;
      const rect = deps.box.rect();
      const line = 0.72 * rect.height;
      void deps.box.moveTo(rect.x, term.y - line);
      renderer.setPerchTarget({ edgeLocalYpx: term.y - deps.box.rect().y });
      terminalAtSeat = { ...term };
      return;
    }
    if (posture === "fall") {
      faller.cancel();
      drop();
      return;
    }
    if (posture !== "stand") return;
    const page = deps.page();
    const rect = deps.box.rect();
    const anchor = renderer.getCharacterAnchor();
    if (!anchor) return;
    const feetX = rect.x + anchor.x;
    const width = renderer.getCharacterWidthPx();
    const half = width === null ? 0 : width / 2;
    const left = page.x + half;
    const right = page.x + page.width - half;
    const nextFeetX =
      left <= right ? Math.max(left, Math.min(feetX, right)) : page.x + page.width / 2;
    void deps.box.moveTo(rect.x + (nextFeetX - feetX), page.y + page.height - anchor.y);
  }

  return {
    posture: () => posture,
    grab,
    dragTo,
    release,
    seat,
    terminalMoved,
    resized,
  };
}
