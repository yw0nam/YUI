import type { ScreenRect } from "../../../src/contract";
import type { Renderer } from "../../../src/renderer";
import type { DragLimits } from "../scene/window";
import type { Box } from "./box";

export type Posture = "stand" | "sit" | "fall";
export type Side = "left" | "right";

export interface BodyDeps {
  renderer: Pick<
    Renderer,
    | "onTick"
    | "playMotion"
    | "getCurrentMotion"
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
}

export function browserSide(
  browser: ScreenRect,
  page: ScreenRect,
  standOff: number,
): Side | null {
  const fits = (side: Side) => {
    const edgeX = side === "right" ? browser.x + browser.width : browser.x;
    const x = side === "left" ? edgeX - standOff : edgeX + standOff;
    return x >= page.x && x <= page.x + page.width;
  };
  return fits("right") ? "right" : fits("left") ? "left" : null;
}

export function createBody(deps: BodyDeps): Body {
  const { renderer } = deps;
  let posture: Posture = "stand";

  const setPosture = (next: Posture): void => {
    if (posture === next) return;
    posture = next;
    deps.onPosture?.(next);
  };

  return {
    posture: () => posture,
    seat() {
      void deps;
      void renderer;
      void setPosture;
      void browserSide;
      setPosture("stand");
    },
    browserMoved() {},
    async comeDown() {},
    resized() {},
  };
}
