/** Stores the portrait drawn from each loaded model on the window's preset when it has no photo. */

import type { storePortrait } from "../../io/assets/card/card-portrait";
import type { Logger } from "../../logger";
import type { VrmLoadResult } from "../../renderer";
import type { PresetRegistry } from "../../settings/preset/preset-registry";

/** Whether a load draws a portrait: the window's preset has no photo. */
export function wantsPortrait(registry: Pick<PresetRegistry, "get">, presetId: string): boolean {
  return !registry.get().list.find((entry) => entry.id === presetId)?.thumbnail;
}

export function wirePortrait(deps: {
  presetId: string;
  registry: Pick<PresetRegistry, "setPortrait">;
  onVrmLoaded: (cb: (result: VrmLoadResult) => void) => () => void;
  store: typeof storePortrait;
  log: Pick<Logger, "warn">;
}): () => void {
  const { presetId, registry, onVrmLoaded, store, log } = deps;
  let pending: Promise<unknown> = Promise.resolve();
  return onVrmLoaded((result) => {
    if (result.portrait === undefined) return;
    const picture = result.portrait;
    pending = pending.then(async () => {
      if (picture === null) {
        registry.setPortrait(presetId, null);
        return;
      }
      try {
        const url = await store(presetId, picture);
        registry.setPortrait(presetId, url);
      } catch (error) {
        log.warn("portrait_store_failed", { preset: presetId, error: String(error) });
        registry.setPortrait(presetId, null);
      }
    });
  });
}
