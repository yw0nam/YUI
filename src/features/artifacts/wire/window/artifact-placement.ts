/** The Artifact window's box beside this pet window, read in screen points. */

import type { ScreenRect } from "../../../../contract";
import {
  ARTIFACT_DEFAULT_HEIGHT,
  artifactInPlaceRect,
  artifactWindowRect,
} from "../../../../io/window/geometry/artifact-position";
import { petAnchorRect } from "../../../../io/window/geometry/beside-pet";
import type { ReadFootprint } from "../../../../io/window/geometry/footprint";
import {
  listScreenMonitors,
  primaryScreenMonitor,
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
  footprint?: ReadFootprint,
): Promise<ScreenRect & { side: "left" | "right" }> {
  const [pet, list, primary, avoided] = await Promise.all([
    petAnchorRect(footprint),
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

export async function artifactRectInPlace(
  kind: ArtifactKind,
  frame: ScreenRect,
): Promise<ScreenRect> {
  const [list, primary] = await Promise.all([listScreenMonitors(), primaryScreenMonitor()]);
  const monitors = list.length ? list : primary ? [primary] : [];
  const workArea = nearestWorkArea(
    { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 },
    monitors,
  );
  return artifactInPlaceRect({ frame, height: panelHeight(kind), workArea });
}
