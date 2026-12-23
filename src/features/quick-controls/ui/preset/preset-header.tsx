/** The strip over the tabs: every character's face and name; picking one hands its id to `onEditTarget`. */

import "./preset.css";
import type { Ref } from "react";
import type { PersonaConfig } from "../../../../config/validators/persona/types";
import type { Logger } from "../../../../logger";
import type { createAgentNotifySettings } from "../../../../settings/backend/agent-notify-settings";
import type { createAgentSettings } from "../../../../settings/backend/agent-settings";
import type { PetWindows } from "../../../../settings/preset/pet-windows";
import type { PresetRegistry } from "../../../../settings/preset/preset-registry";
import { useNotify } from "../../../../ui/use-snapshot/use-notify";
import { CharacterHeader } from "./character-header";
import type { EditedPreset } from "./edited-preset";

export interface PresetHeaderHandle {
  close(): void;
}

export interface PresetHeaderProps {
  edited: EditedPreset;
  registry: Pick<PresetRegistry, "get" | "subscribe">;
  log: Logger;
  petWindows?: PetWindows;
  boundId?: string | null;
  /** Takes the picked preset as the one the window edits. */
  onEditTarget: (id: string) => void;
  agentNotifySettings?: ReturnType<typeof createAgentNotifySettings>;
  agentSettings?: Pick<
    ReturnType<typeof createAgentSettings>,
    "current" | "subscribe" | "reloadFromStorage"
  >;
  getPersona?: () => PersonaConfig | undefined;
  removeCardThumbnail?: (id: string) => Promise<void>;
  pickPhoto?: (presetId: string) => Promise<string | null>;
  handle: Ref<PresetHeaderHandle>;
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
