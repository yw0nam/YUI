/** Resolves a preset's display, editable, and raw routing names from its card or registry entry. */

import type { Card, PersonaConfig } from "../config/validators/persona/types";
import { displayName, isUnnamedBuiltIn } from "../io/chat/card/resolve-card";
import { localStorageAgentStorage } from "../settings/backend/agent-settings";
import type { PresetEntry } from "../settings/preset/active-preset";
import { resolveStorageKey } from "../settings/preset/preset-keys";
import { getLocale, t } from "./i18n";

export interface DisplayNameOptions {
  /** Live card (`null` when using the bundled default card); `undefined` reads stored `yui.agent`. */
  card?: Pick<Card, "name"> | null;
  persona?: PersonaConfig;
}

function resolveCardName(
  entry: Pick<PresetEntry, "id" | "name">,
  opts?: DisplayNameOptions,
): Pick<Card, "name"> | undefined {
  if (!isUnnamedBuiltIn(entry)) return opts?.card ?? undefined;
  const card =
    opts?.card !== undefined
      ? opts.card
      : localStorageAgentStorage(resolveStorageKey("yui.agent", entry.id)).load()?.card;
  return card ?? opts?.persona?.cards[getLocale()];
}

/** UI display name of `entry`: unnamed default reads its card, else `entry.name`, falling back to `character.unnamed`. */
export function presetDisplayName(
  entry: Pick<PresetEntry, "id" | "name">,
  opts?: DisplayNameOptions,
): string {
  return displayName(resolveCardName(entry, opts), entry, t("character.unnamed"));
}

/** Raw routing name of `entry`: resolves unnamed default's card name when non-blank, else keeps raw `entry.name`. */
export function rawCharacterName(
  entry: Pick<PresetEntry, "id" | "name">,
  opts?: DisplayNameOptions,
): string {
  return displayName(resolveCardName(entry, opts), entry, entry.name);
}

/** Editable card/preset name for rename inputs: empty string when unnamed built-in has a blank card, else its name. */
export function editablePresetName(
  entry: Pick<PresetEntry, "id" | "name">,
  opts?: DisplayNameOptions,
): string {
  if (!isUnnamedBuiltIn(entry)) return entry.name;
  return resolveCardName(entry, opts)?.name ?? "";
}
