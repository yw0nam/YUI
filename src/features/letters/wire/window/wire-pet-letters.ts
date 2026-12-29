/** The pet window's side of its Letters window: its bridge, the opening, the user's reads and throws, and the window's lifetime. */

import type { Letter, LettersStore } from "../../../../settings/letters/letters-store";
import { createLettersBridge } from "../../io/bridge/letters-bridge";
import { createLettersWindowController } from "../../io/window/letters-window";
import { lettersRectBesidePet } from "./letters-placement";

export function wirePetLetters(deps: {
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
  const bridge = createLettersBridge(undefined, { windowKind: "pet" });
  const controller = createLettersWindowController({
    presetId: deps.presetId,
    rect: lettersRectBesidePet,
    bridge,
    ...(deps.away ? { away: deps.away } : {}),
  });
  const now = deps.now ?? (() => Date.now());
  const offOp = bridge.onOp((op) => {
    switch (op.op) {
      case "read":
        if (!controller.isOpen()) break;
        deps.letters.markRead(op.id, op.written_at, now());
        break;
      case "throw_away": {
        const letter = deps.letters.throwAway(op.id, op.written_at);
        if (letter) deps.onThrown(letter);
        break;
      }
      case "close":
        controller.close();
        break;
      case "open_things":
        deps.openThings();
        break;
      case "ready":
      case "height":
        break;
    }
  });
  return {
    open: (from) => controller.open(from),
    side: controller.side,
    isOpen: controller.isOpen,
    dispose() {
      offOp();
      controller.dispose();
      bridge.dispose();
    },
  };
}
