/** Renames a character across the preset registry and its stored or live card name. */

import { patchStoredCardName } from "../backend/agent-settings";
import type { PresetEntry } from "./active-preset";
import { DEFAULT_PRESET_ID } from "./preset-keys";
import type { PresetRegistry } from "./preset-registry";

export function renameCharacter(p: {
  entry: Pick<PresetEntry, "id" | "name">;
  name: string;
  registry?: Pick<PresetRegistry, "rename">;
  /** Updates the currently edited card directly; when omitted, patches stored `card.name` if present. */
  updateCardName?: (name: string) => void;
  /** Permits clearing the name on `default` to restore the unnamed built-in preset with `card.name = ""`. */
  allowBlankDefault?: boolean;
}): boolean {
  const trimmed = p.name.trim();
  if (trimmed.toLowerCase() === DEFAULT_PRESET_ID) return false;
  const syncCard = (next: string): void => {
    if (p.updateCardName) p.updateCardName(next);
    else patchStoredCardName(p.entry.id, next);
  };
  if (p.allowBlankDefault && p.entry.id === DEFAULT_PRESET_ID && trimmed === "") {
    if (p.entry.name !== DEFAULT_PRESET_ID) p.registry?.rename(p.entry.id, DEFAULT_PRESET_ID);
    syncCard("");
    return true;
  }
  const ok = p.registry ? p.registry.rename(p.entry.id, trimmed) : true;
  if (!ok) return false;
  syncCard(trimmed);
  return true;
}
