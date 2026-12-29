/** The pet window's side of its Letters window. */

import type { Letter, LettersStore } from "../../../../settings/letters/letters-store";

export function wirePetLetters(_deps: {
  presetId: string | null;
  letters: Pick<LettersStore, "markRead" | "throwAway">;
  now?: () => number;
  onThrown(letter: Letter): void;
  openThings(): void;
  away?: { get(): boolean; subscribe(cb: (hidden: boolean) => void): () => void };
}): {
  open(from: "mark" | "menu"): void;
  side(): "left" | "right";
  isOpen(): boolean;
  dispose(): void;
} {
  return {
    open() {},
    side: () => "right",
    isOpen: () => false,
    dispose() {},
  };
}
