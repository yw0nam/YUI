/** Reads where she is on screen from the renderer's probes, in screen points. */
// concept-owner: footprint
import type { ScreenPoint, ScreenRect } from "../../../contract";
import type { Renderer } from "../../../renderer/types";

/** Where she is, in screen points: her feet, her body box, and her seat. */
export interface Footprint {
  feet: ScreenPoint;
  /** Her body box: width at the feet (getCharacterWidthPx) centred on feet.x, height charHpx standing on feet.y. */
  box: ScreenRect;
  seat: ScreenPoint;
}

export type ReadFootprint = () => Promise<Footprint | null>;

/** Her feet in her window's client CSS px, or null when no VRM is loaded. */
export function readCharacterAnchor(
  renderer: Pick<Renderer, "getCharacterAnchor">,
): ReturnType<Renderer["getCharacterAnchor"]> {
  return renderer.getCharacterAnchor();
}

export function createFootprintReader(deps: {
  renderer: Pick<Renderer, "getCharacterAnchor" | "getCharacterWidthPx" | "getPerchProbe">;
  /** The real pet window's content origin in screen points. */
  contentOrigin(): Promise<ScreenPoint>;
}): ReadFootprint {
  const { renderer, contentOrigin } = deps;
  return async () => {
    const anchor = renderer.getCharacterAnchor();
    const width = renderer.getCharacterWidthPx();
    const probe = renderer.getPerchProbe();
    if (!anchor || width === null || !probe) return null;
    const origin = await contentOrigin();
    const feet = { x: origin.x + anchor.x, y: origin.y + anchor.y };
    return {
      feet,
      box: {
        x: feet.x - width / 2,
        y: feet.y - probe.charHpx,
        width,
        height: probe.charHpx,
      },
      seat: { x: origin.x + probe.seatPx.x, y: origin.y + probe.seatPx.y },
    };
  };
}
