/** Resolves a preset's display name for Settings › Permissions Local files and commands rows. */

import type { PersonaConfig } from "../../../../config/validators/persona/types";
import { type PresetState, readPresetName } from "../../../../settings/preset/active-preset";
import { presetDisplayName } from "../../../../ui/preset-display-name";

/** Returns a resolver that names a preset from the live registry, falling back to storage. */
export function createPresetNameResolver(deps: {
  getPresets: () => PresetState;
  getPersona: () => PersonaConfig | undefined;
}): (presetId: string) => string {
  return (presetId) => {
    const entry = deps.getPresets().list.find((p) => p.id === presetId);
    return entry
      ? presetDisplayName(entry, { persona: deps.getPersona() })
      : readPresetName(presetId);
  };
}
