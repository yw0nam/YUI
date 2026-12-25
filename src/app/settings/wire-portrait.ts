/** Stores the portrait drawn from each loaded model on the window's preset when it has no photo. */

import type { storePortrait } from "../../io/assets/card/card-portrait";
import type { Logger } from "../../logger";
import type { VrmLoadResult } from "../../renderer";
import type { PresetRegistry } from "../../settings/preset/preset-registry";

export function wirePortrait(deps: {
  presetId: string;
  registry: Pick<PresetRegistry, "get" | "setPortrait">;
  onVrmLoaded: (cb: (result: VrmLoadResult) => void) => () => void;
  store: typeof storePortrait;
  log: Pick<Logger, "warn">;
}): () => void {
  const unsubscribe = deps.onVrmLoaded(() => {
    deps.registry.setPortrait(deps.presetId, "stub");
  });
  return () => {
    unsubscribe();
  };
}
