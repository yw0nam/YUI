import type { ScreenPoint, ScreenRect } from "../../../src/contract";
import type { Renderer } from "../../../src/renderer";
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

export function createBody(_deps: BodyDeps): Body {
  return {
    posture: () => "stand",
    grab() {},
    dragTo() {},
    release() {},
    seat() {},
    terminalMoved() {},
    resized() {},
  };
}
