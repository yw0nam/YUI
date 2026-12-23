/** The edited character's display name, rendered again on each change of it. */

import type { Card, PersonaConfig } from "../../../../config/validators/persona/types";
import type { createAgentSettings } from "../../../../settings/backend/agent-settings";
import { presetEntryFor } from "../../../../settings/preset/active-preset";
import { presetDisplayName } from "../../../../ui/preset-display-name";
import { useNotify } from "../../../../ui/use-snapshot/use-notify";
import type { EditedPreset } from "./edited-preset";

type AgentSub = Pick<ReturnType<typeof createAgentSettings>, "current" | "subscribe">;

/** The edited character's display name, rendered again on each change of it. */
export function useEditedName(
  edited: EditedPreset,
  opts?: { card?: Pick<Card, "name"> | null; persona?: PersonaConfig; agentSettings?: AgentSub },
): string {
  useNotify(edited.subscribe);
  useNotify(opts?.agentSettings?.subscribe);
  const card = opts?.agentSettings ? opts.agentSettings.current().card : opts?.card;
  return presetDisplayName(presetEntryFor(edited.get(), edited.shownId), {
    card,
    persona: opts?.persona,
  });
}
