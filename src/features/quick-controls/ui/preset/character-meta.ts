/** A character's window state, in the words the character header and the settings stage show. */

import { t } from "../../../../ui/i18n";

export type CharacterState = "main" | "open" | "off";

const STATE_WORD: Record<CharacterState, string> = {
  main: "head.main",
  open: "preset.window_open",
  off: "head.off",
};

/** `id`'s window state and its localized label. */
export function characterMeta(p: { id: string; main: string; isOpen: (id: string) => boolean }): {
  state: CharacterState;
  line: string;
} {
  const state: CharacterState = p.id === p.main ? "main" : p.isOpen(p.id) ? "open" : "off";
  return { state, line: t(STATE_WORD[state]) };
}
