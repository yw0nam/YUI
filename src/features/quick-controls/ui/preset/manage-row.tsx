/** Add or manage characters: photo, name, delete, main window and copy URL of each one, and a new one. */

import "../row-actions.css";
import "./preset.css";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PersonaConfig } from "../../../../config/validators/persona/types";
import type { Logger } from "../../../../logger";
import {
  type createAgentNotifySettings,
  ingressUrl,
} from "../../../../settings/backend/agent-notify-settings";
import type { createAgentSettings } from "../../../../settings/backend/agent-settings";
import { isPresetOpen, type PetWindows } from "../../../../settings/preset/pet-windows";
import type { PresetRegistry } from "../../../../settings/preset/preset-registry";
import { DisclosureRow } from "../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../ui/i18n";
import { useNotify } from "../../../../ui/use-snapshot/use-notify";
import type { EditedPreset } from "./edited-preset";
import { PhotoDialog } from "./photo-dialog/photo-dialog";
import { type PhotoRequest, PresetManage } from "./preset-manage";
import { useEditedName } from "./use-edited-name";

export interface ManageRowProps {
  edited: EditedPreset;
  registry: Pick<
    PresetRegistry,
    "get" | "activate" | "create" | "rename" | "remove" | "setThumbnail"
  >;
  petWindows?: Pick<PetWindows, "get" | "subscribe">;
  boundId?: string | null;
  agentNotifySettings?: ReturnType<typeof createAgentNotifySettings>;
  agentSettings?: Pick<
    ReturnType<typeof createAgentSettings>,
    "current" | "subscribe" | "reloadFromStorage"
  >;
  getPersona?: () => PersonaConfig | undefined;
  /** Deletes a removed preset's thumbnail file; injected by the app wiring. */
  removeCardThumbnail?: (id: string) => Promise<void>;
  /** Opens the photo picker for a preset; injected under Tauri. */
  pickPhoto?: (presetId: string) => Promise<string | null>;
  log: Logger;
}

export function ManageRow({
  edited,
  registry,
  petWindows,
  boundId = null,
  agentNotifySettings,
  agentSettings,
  getPersona,
  removeCardThumbnail,
  pickPhoto,
  log,
}: ManageRowProps) {
  useNotify(edited.subscribe);
  useNotify(petWindows?.subscribe);
  useNotify(agentNotifySettings?.subscribe);
  useNotify(agentSettings?.subscribe);
  const list = useRef<HTMLDivElement>(null);
  const [photo, setPhoto] = useState<PhotoRequest | null>(null);
  const card = agentSettings?.current().card;
  const persona = getPersona?.();
  const name = useEditedName(edited, { card, persona });
  const ingress = agentNotifySettings?.get();
  const openWindows = petWindows?.get() ?? [];
  return (
    <DisclosureRow label={t("preset.manage")}>
      <div className="yui-preset-manage" ref={list}>
        <PresetManage
          root={list}
          state={edited.get()}
          registry={registry}
          log={log}
          editedId={edited.shownId}
          editedCard={card}
          editedName={name}
          getPersona={getPersona}
          onRename={(id) => {
            if (id === edited.shownId) agentSettings?.reloadFromStorage();
          }}
          isOpen={(id) => isPresetOpen(openWindows, id)}
          boundId={boundId}
          removeCardThumbnail={removeCardThumbnail}
          pickPhoto={pickPhoto}
          presetUrl={(id) => (ingress?.enabled ? ingressUrl(ingress.port, id) : null)}
          onPhoto={setPhoto}
        />
      </div>
      {photo &&
        createPortal(
          <PhotoDialog {...photo} persona={persona} log={log} onClosed={() => setPhoto(null)} />,
          document.body,
        )}
    </DisclosureRow>
  );
}
