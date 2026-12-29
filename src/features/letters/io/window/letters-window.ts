/** A pet window's zero-privilege Letters window controller. */

import type { ScreenRect } from "../../../../contract";
import { windowLabel } from "../../../../settings/preset/pet-windows";
import type { LettersBridge, LettersFrom, LettersSide } from "../bridge/letters-bridge";

export interface LettersWindowController {
  open(from: LettersFrom): void;
  close(): void;
  isOpen(): boolean;
  side(): LettersSide;
  dispose(): void;
}

/** The Letters window's label: "letters" beside main, `letters-<id>` beside a bound pet window. */
export const lettersWindowLabel = (presetId: string | null): string =>
  presetId === null ? "letters" : windowLabel("letters", presetId);

export function createLettersWindowController(_deps: {
  presetId: string | null;
  rect(height: number): Promise<ScreenRect & { side: LettersSide }>;
  bridge: Pick<LettersBridge, "emitEnter" | "emitLeave" | "onOp">;
  away?: { get(): boolean; subscribe(cb: (hidden: boolean) => void): () => void };
}): LettersWindowController {
  return {
    open() {},
    close() {},
    isOpen: () => false,
    side: () => "right",
    dispose() {},
  };
}
