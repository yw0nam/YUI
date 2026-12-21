/** The Notepad's rule: she holds it while a paper line occupies her bubble and she can perform. */

import type { CharacterAvailability } from "../../../ambient/availability/character-availability";
import type { Renderer } from "../../../renderer";
import type { BubbleLook } from "../../../ui/message/speech-bubble";

export interface NotepadReactionDeps {
  /** Her standing and body readiness. */
  availability: Pick<CharacterAvailability, "isStanding" | "isInTurnBodyFree">;
  /** The Mouth tape state, the clips to preload and the Notepad. */
  renderer: Pick<Renderer, "preloadMotion" | "setNotepad" | "isNotepadHeld" | "isMouthTaped">;
  onLineChange(listener: (line: { look: BubbleLook } | null) => void): () => void;
}

export interface NotepadReaction {
  /** The look her next line begins in. */
  bubbleLook(): BubbleLook;
  /** Whether she holds the Notepad on screen now. */
  holding(): "notepad" | null;
  dispose(): void;
}

export function createNotepadReaction(_deps: NotepadReactionDeps): NotepadReaction {
  return {
    bubbleLook: () => "cloud",
    holding: () => null,
    dispose() {},
  };
}
