/** Wires the relation shift staging into this pet window: its layers, her head and chest, and the Relations switch. */
import type { Shift } from "../../ambient/relation-shift/shift-detector";
import type { Renderer } from "../../renderer";
import type { FlagSettingsStore } from "../../settings/persisted-store";
import { mountShiftLayers } from "../../ui/relation-shift/staging/layers";
import { createShiftStaging, type StagingPoint } from "../../ui/relation-shift/staging/staging";

/** The top of her drawing (its opaque box) over her head bone's x, and her chest bone, in window CSS px. */
function stagingPoints(renderer: Pick<Renderer, "getTapPoints" | "getSilhouetteBounds">): {
  head: StagingPoint | null;
  chest: StagingPoint | null;
} {
  const tap = renderer.getTapPoints();
  const box = renderer.getSilhouetteBounds();
  const head = box ? { x: tap?.head?.x ?? (box.left + box.right) / 2, y: box.top } : null;
  return { head, chest: tap?.chest ?? null };
}

export function wireShiftStaging(deps: {
  root: HTMLElement;
  stage: HTMLElement;
  overlay: HTMLElement;
  renderer: Pick<Renderer, "getTapPoints" | "getSilhouetteBounds">;
  relationsSwitch: Pick<FlagSettingsStore, "get" | "subscribe">;
  register: (dispose: () => void) => void;
}): { play(shift: Shift): Promise<void> } {
  const layers = mountShiftLayers(deps);
  const staging = createShiftStaging({
    root: deps.root,
    stage: deps.stage,
    behind: layers.behind,
    front: layers.front,
    points: () => stagingPoints(deps.renderer),
  });
  deps.register(layers.dispose);
  deps.register(staging.dispose);
  deps.register(
    deps.relationsSwitch.subscribe(() => {
      if (!deps.relationsSwitch.get().enabled) staging.cancel();
    }),
  );
  return { play: staging.play };
}
