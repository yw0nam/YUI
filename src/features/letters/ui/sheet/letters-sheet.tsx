/** The letter sheet facade: mounts the folded-paper sheet and tracks open/past reading and actions. */

import type { LettersStore } from "../../../../settings/letters/letters-store";

export interface LetterRef {
  id: string;
  written_at: number;
}

export interface LettersSheetDeps {
  letters: Pick<LettersStore, "open" | "past" | "subscribe">;
  name(): string;
  now?(): number;
  startDragging?: () => void;
  actions: {
    read(ref: LetterRef): void;
    throwAway(ref: LetterRef): void;
    close(): void;
    openThings(): void;
  };
  onHeight(px: number): void;
}

export interface LettersSheet {
  enter(at: { side: "left" | "right"; from: "mark" | "menu"; resume?: boolean }): void;
  leave(): void;
  refresh(): void;
  dispose(): void;
}

export function createLettersSheet(_host: HTMLElement, _deps: LettersSheetDeps): LettersSheet {
  return {
    enter() {},
    leave() {},
    refresh() {},
    dispose() {},
  };
}
