/** The stage's foot: the window's own character's name over her window state. */

import type { PersonaConfig } from "../../../../config/validators/persona/types";
import type { createAgentSettings } from "../../../../settings/backend/agent-settings";
import { presetEntryFor, presetIdForWindow } from "../../../../settings/preset/active-preset";
import { isPresetOpen, type PetWindows } from "../../../../settings/preset/pet-windows";
import type { PresetRegistry } from "../../../../settings/preset/preset-registry";
import { subscribe as subscribeLocale } from "../../../../ui/i18n";
import { presetDisplayName } from "../../../../ui/preset-display-name";
import { useNotify } from "../../../../ui/use-snapshot/use-notify";
import { characterMeta } from "../preset/character-meta";

type Subscribe = (cb: () => void) => () => void;

/** Storage events and focus: another window may have written her card or preset name. */
const onWindowCue: Subscribe = (cb) => {
  window.addEventListener("storage", cb);
  window.addEventListener("focus", cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener("focus", cb);
  };
};

export interface StageFootProps {
  presetRegistry: Pick<PresetRegistry, "get" | "subscribe">;
  petWindows: Pick<PetWindows, "get" | "subscribe">;
  /** The bound preset; null in main's settings window. */
  boundId: string | null;
  agentSettings?: Pick<ReturnType<typeof createAgentSettings>, "current" | "subscribe">;
  getPersona?: () => PersonaConfig | undefined;
  /** Another window's settings change. */
  onSettingsChanged: Subscribe;
}

export function StageFoot(p: StageFootProps) {
  useNotify(p.presetRegistry.subscribe);
  useNotify(p.petWindows.subscribe);
  useNotify(subscribeLocale);
  useNotify(p.agentSettings?.subscribe);
  useNotify(p.onSettingsChanged);
  useNotify(onWindowCue);
  const state = p.presetRegistry.get();
  const entry = presetEntryFor(state, p.boundId);
  const open = p.petWindows.get();
  const { line } = characterMeta({
    id: entry.id,
    main: state.active,
    isOpen: (id) => isPresetOpen(open, id),
  });
  const ownCard =
    p.agentSettings && entry.id === presetIdForWindow()
      ? p.agentSettings.current().card
      : undefined;
  const name = presetDisplayName(entry, { card: ownCard, persona: p.getPersona?.() });
  return (
    <div className="yui-settings-stage__foot">
      <span className="yui-settings-stage__name">{name}</span>
      <span className="yui-settings-stage__meta">{line}</span>
    </div>
  );
}
