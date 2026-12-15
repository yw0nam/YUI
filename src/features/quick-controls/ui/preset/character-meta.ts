/** A character's window state, in the words the character header and the settings stage show. */

import {
  type CharacterWindowState,
  characterWindowState,
} from "../../../../settings/preset/pet-windows";
import { t } from "../../../../ui/i18n";

export type CharacterState = CharacterWindowState;

const STATE_WORD: Record<CharacterState, string> = {
  main: "head.main",
  open: "preset.window_open",
  off: "head.off",
};

/** `id`'s window state and its localized label. */
export function characterMeta(p: { id: string; main: string; open: readonly string[] }): {
  state: CharacterState;
  line: string;
} {
  const state = characterWindowState(p.id, p.main, p.open);
  return { state, line: t(STATE_WORD[state]) };
}
