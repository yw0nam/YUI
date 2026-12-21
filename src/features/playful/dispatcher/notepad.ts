/** The Notepad's rule: she holds it while a paper line occupies her bubble and she can perform. */

import type { BubbleLook } from "../../../ui/message/speech-bubble";

export interface NotepadReactionDeps {
  /** Whether the Mouth tape is on her mouth now. */
  taped: () => boolean;
  onLineChange(listener: (line: { look: BubbleLook } | null) => void): () => void;
  /** Whether she is standing with her body free. */
  canPerform: () => boolean;
  /** Loads the three Notepad clips. */
  preload: () => Promise<void>;
  setNotepad: (on: boolean) => void;
}

export interface NotepadReaction {
  /** The look her next line begins in. */
  bubbleLook(): BubbleLook;
  dispose(): void;
}

export function createNotepadReaction(_deps: NotepadReactionDeps): NotepadReaction {
  return {
    bubbleLook: () => "cloud",
    dispose() {},
  };
}