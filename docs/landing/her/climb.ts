import type { ScreenRect } from "../../../src/contract";
import type { Renderer } from "../../../src/renderer";
import type { Box } from "./box";
import type { Body } from "./body";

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
  /** The page or the browser changed size while she climbs. */
  resized(): void;
}

export function createClimb(deps: ClimbDeps): Climb {
  void deps;
  return {
    async climb() {},
    resized() {},
  };
}
