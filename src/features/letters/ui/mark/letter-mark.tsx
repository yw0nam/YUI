/** The letter mark in her pet window: envelope beside her waist while an open letter is unread. */

import type { LettersStore } from "../../../../settings/letters/letters-store";

export interface LetterMarkDeps {
  letters: Pick<LettersStore, "open" | "subscribe">;
  name(): string;
  place(): { x: number; y: number } | null | Promise<{ x: number; y: number } | null>;
  onPress(): void;
}

export interface LetterMark {
  dispose(): void;
}

export function createLetterMark(_mount: HTMLElement, _deps: LetterMarkDeps): LetterMark {
  return {
    dispose() {},
  };
}
