/** The Artifact window's box beside this pet window, read in screen points. */

import type { ScreenRect } from "../../../../contract";
import { artifactWindowRect } from "../../../../io/window/geometry/artifact-position";
import {
  listScreenMonitors,
  primaryScreenMonitor,
  screenWindow,
} from "../../../../io/window/geometry/tauri-frame-window";
import { nearestWorkArea } from "../../../../io/window/geometry/threads-position";

import type { ArtifactKind } from "../../io/artifact-types";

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
    kind,
    ...(avoided ? { avoidSide: avoided.side, avoidRect: avoided.rect } : {}),
  });
}
