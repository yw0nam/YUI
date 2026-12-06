/** Open-character cast resolver for the unified window: names from the registry and the default's card, which the view maps to display names. */

import { createConfigStore } from "../../../config/store";
import type { PersonaConfig } from "../../../config/validators/persona/types";
import type { Logger } from "../../../logger";
import type { PresetEntry } from "../../../settings/preset/active-preset";
import { readOpenPresets } from "../../../settings/preset/pet-windows";
import { rawCharacterName } from "../../../ui/preset-display-name";

export function createOpenCast(deps: {
  onPersona: () => void;
  isDisposed: () => boolean;
  log: Pick<Logger, "warn">;
}): {
  cast: () => PresetEntry[];
} {
  let persona: PersonaConfig | undefined;
  void createConfigStore()
    .load()
    .then((cfg) => {
      if (deps.isDisposed()) return;
      persona = cfg.persona;
      deps.onPersona();
    })
    .catch((error: unknown) => {
      deps.log.warn("unified_persona_load_failed", { error: String(error) });
    });

  return {
    cast: () => readOpenPresets().map((e) => ({ ...e, name: rawCharacterName(e, { persona }) })),
  };
}
