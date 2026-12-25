import type { ScreenPoint, ScreenRect } from "../../../src/contract";
import type { MotionClaim, Renderer } from "../../../src/renderer";
import { inCatchZone } from "../../../src/renderer/geometry/probe/perch-geometry";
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
  /** Seats her on the terminal without a drag, for the keyboard. */
  seat(): void;
  /** Called in the terminal's own move event: she goes along in the same frame. */
  terminalMoved(): void;
  /** The page or her box has a new size. */
  resized(): void;
}

export function createBody(deps: BodyDeps): Body {
  const { renderer } = deps;
  let posture: Posture = "stand";
  let dragOffset: ScreenPoint = { x: 0, y: 0 };
  let dragClaim: MotionClaim | null = null;
  let sitClaim: MotionClaim | null = null;
  let terminalAtSeat: ScreenRect | null = null;

  const setPosture = (next: Posture): void => {
    if (posture === next) return;
    posture = next;
    deps.onPosture(next);
  };

  const endDrag = (): void => {
    dragClaim?.release();
    dragClaim = null;
  };

  const seat = (): void => {
    const term = deps.terminal();
    if (!term) return;
    endDrag();
    const rect = deps.box.rect();
    const line = 0.72 * rect.height;
    void deps.box.moveTo(rect.x, term.y - line);
    renderer.setPerchTarget({ edgeLocalYpx: term.y - deps.box.rect().y });
    sitClaim = renderer.playMotion({ id: "window_sit" });
    terminalAtSeat = { ...term };
    setPosture("sit");
  };

  const grab = (at: ScreenPoint): void => {
    const rect = deps.box.rect();
    dragOffset = { x: at.x - rect.x, y: at.y - rect.y };
    endDrag();
    if (posture === "sit") {
      renderer.setPerchTarget(null);
      sitClaim?.release();
      sitClaim = null;
      terminalAtSeat = null;
    }
    dragClaim = renderer.playMotion({ id: "drag" });
    setPosture("drag");
  };

  const dragTo = (at: ScreenPoint): void => {
    const x = at.x - dragOffset.x;
    let y = at.y - dragOffset.y;
    const anchor = renderer.getCharacterAnchor();
    if (anchor) {
      const floor = deps.page().y + deps.page().height;
      const maxY = floor - anchor.y;
      if (y > maxY) y = maxY;
    }
    void deps.box.moveTo(x, y);
  };

  const release = (): void => {
    endDrag();
    const term = deps.terminal();
    const probe = renderer.getPerchProbe();
    const rect = deps.box.rect();
    if (
      term &&
      probe &&
      inCatchZone({ x: rect.x + probe.seatPx.x, y: rect.y + probe.seatPx.y }, term, probe.charHpx)
    ) {
      seat();
    }
  };

  const terminalMoved = (): void => {
    if (posture !== "sit" || !terminalAtSeat) return;
    const term = deps.terminal();
    if (!term) return;
    const dx = term.x - terminalAtSeat.x;
    const dy = term.y - terminalAtSeat.y;
    terminalAtSeat = { ...term };
    if (dx === 0 && dy === 0) return;
    const rect = deps.box.rect();
    void deps.box.moveTo(rect.x + dx, rect.y + dy);
  };

  return {
    posture: () => posture,
    grab,
    dragTo,
    release,
    seat,
    terminalMoved,
    resized() {},
  };
}
