/** The Artifact window's box beside this pet window, read in screen points. */

import type { ScreenRect } from "../../../../contract";
import {
  ARTIFACT_DEFAULT_HEIGHT,
  artifactWindowRect,
} from "../../../../io/window/geometry/artifact-position";
import {
  listScreenMonitors,
  primaryScreenMonitor,
  screenWindow,
} from "../../../../io/window/geometry/tauri-frame-window";
import { nearestWorkArea } from "../../../../io/window/geometry/threads-position";

import type { ArtifactKind } from "../../io/artifact-types";

/** Panel height for an HTML report, below the pet window's 600. */
const ARTIFACT_HTML_HEIGHT = 560;

/** Panel height a kind asks for. */
const panelHeight = (kind: ArtifactKind): number =>
  kind === "html" ? ARTIFACT_HTML_HEIGHT : ARTIFACT_DEFAULT_HEIGHT;

export interface ArtifactAvoidTarget {
  side: "left" | "right";
  rect?: Pick<ScreenRect, "x" | "width">;
}

export async function artifactRectBesidePet(
  kind: ArtifactKind,
  avoid?: () => ArtifactAvoidTarget | null | Promise<ArtifactAvoidTarget | null>,
): Promise<ScreenRect & { side: "left" | "right" }> {
  const [pet, list, primary, avoided] = await Promise.all([
    screenWindow().frame(),
    listScreenMonitors(),
    primaryScreenMonitor(),
    avoid?.() ?? null,
  ]);
  const monitors = list.length ? list : primary ? [primary] : [];
  const workArea = nearestWorkArea(
    { x: pet.x + pet.width / 2, y: pet.y + pet.height / 2 },
    monitors,
  );
  if (!workArea) throw new Error("no monitor");
  return artifactWindowRect({
    pet,
    workArea,
    height: panelHeight(kind),
    ...(avoided ? { avoidSide: avoided.side, avoidRect: avoided.rect } : {}),
  });
}
