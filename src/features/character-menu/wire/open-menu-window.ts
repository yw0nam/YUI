/** Main opens the one Character menu window that every pet window's menu draws in; a bound window opens none. */

import { createCharacterMenuWindow } from "../../../io/window/openers/character-menu-window";

export function openCharacterMenuWindow(deps: {
  bound: boolean;
  onError: (error: unknown) => void;
}): void {
  if (deps.bound) return;
  void createCharacterMenuWindow().catch(deps.onError);
}
