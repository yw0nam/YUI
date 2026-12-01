/** Wires the relation shift staging into this pet window: its layers, her head and chest, and the Relations switch. */
import type { Shift } from "../../ambient/relation-shift/shift-detector";
import type { Renderer } from "../../renderer";
import type { FlagSettingsStore } from "../../settings/persisted-store";
import { mountShiftLayers } from "../../ui/relation-shift/staging/layers";
import { createShiftStaging } from "../../ui/relation-shift/staging/staging";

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
    points: () => ({
      tap: deps.renderer.getTapPoints(),
      silhouette: deps.renderer.getSilhouetteBounds(),
    }),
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
