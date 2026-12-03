/** Resolves a preset's UI display name from its card or registry entry, falling back to `character.unnamed`. */

import type { Card, PersonaConfig } from "../config/validators/persona/types";
import { displayName, isUnnamedBuiltIn } from "../io/chat/card/resolve-card";
import { localStorageAgentStorage } from "../settings/backend/agent-settings";
import type { PresetEntry } from "../settings/preset/active-preset";
import { resolveStorageKey } from "../settings/preset/preset-keys";
import { getLocale, t } from "./i18n";

/** The UI display name of `entry` (default's card name when unnamed, else `entry.name`, else `character.unnamed`). */
export function presetDisplayName(
  entry: Pick<PresetEntry, "id" | "name">,
  opts?: { card?: Pick<Card, "name"> | null; persona?: PersonaConfig },
): string {
  if (!isUnnamedBuiltIn(entry)) return displayName(opts?.card, entry, t("character.unnamed"));
  const stored =
    opts && "card" in opts
      ? opts.card
      : localStorageAgentStorage(resolveStorageKey("yui.agent", entry.id)).load()?.card;
  return displayName(stored ?? opts?.persona?.cards[getLocale()], entry, t("character.unnamed"));
}

/** The editable card/preset name for rename inputs: empty string when unnamed-default has a blank card, else its name. */
export function editablePresetName(
  entry: Pick<PresetEntry, "id" | "name">,
  persona?: PersonaConfig,
): string {
  if (!isUnnamedBuiltIn(entry)) return entry.name;
  const stored = localStorageAgentStorage(resolveStorageKey("yui.agent", entry.id)).load()?.card;
  return (stored ?? persona?.cards[getLocale()])?.name ?? "";
}
