/** The name the edited character goes by: its card's effective name, or `character.unnamed` when blank. */

import type { PersonaConfig } from "../../../../config/validators/persona/types";
import { displayName } from "../../../../io/chat/card/resolve-card";
import type { AgentSettings } from "../../../../settings/backend/agent-settings";
import { presetIdForWindow, readPresetName } from "../../../../settings/preset/active-preset";
import { getLocale, t } from "../../../../ui/i18n";

export function editedCharacterName(
  agent: AgentSettings,
  persona: PersonaConfig | undefined,
): string {
  const id = presetIdForWindow();
  const entry = { id, name: readPresetName(id) };
  const card = agent.card ?? persona?.cards[getLocale()];
  return displayName(card, entry, t("character.unnamed"));
}
