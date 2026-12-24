/** The strip over the tabs: every character's face and name; picking one hands its id to `onEditTarget`. */

import "./preset.css";
import type { PersonaConfig } from "../../../../config/validators/persona/types";
import type { createAgentSettings } from "../../../../settings/backend/agent-settings";
import type { PetWindows } from "../../../../settings/preset/pet-windows";
import { useNotify } from "../../../../ui/use-snapshot/use-notify";
import { CharacterHeader } from "./character-header";
import type { EditedPreset } from "./edited-preset";

export interface PresetHeaderProps {
  edited: EditedPreset;
  petWindows?: PetWindows;
  /** Takes the picked preset as the one the window edits. */
  onEditTarget: (id: string) => void;
  agentSettings?: Pick<
    ReturnType<typeof createAgentSettings>,
    "current" | "subscribe" | "reloadFromStorage"
  >;
  getPersona?: () => PersonaConfig | undefined;
}

export function PresetHeader({
  edited,
  petWindows,
  onEditTarget,
  agentSettings,
  getPersona,
}: PresetHeaderProps) {
  useNotify(edited.subscribe);
  useNotify(petWindows?.subscribe);
  useNotify(agentSettings?.subscribe);
  const state = edited.get();
  return (
    <div className="yui-preset">
      <CharacterHeader
        shownId={edited.shownId}
        list={state.list}
        main={state.active}
        open={petWindows?.get() ?? []}
        editedCard={agentSettings?.current().card}
        getPersona={getPersona}
        onPick={onEditTarget}
      />
    </div>
  );
}
