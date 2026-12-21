/** The Notepad's rule: she holds it while a paper line occupies her bubble and she can perform. */

import { createLogger } from "../../../logger";
import type { BubbleLook } from "../../../ui/message/speech-bubble";

const log = createLogger("notepad");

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

/** How often she is asked whether she can perform again: the Mouth tape's cadence. */
const NOTEPAD_RECHECK_MS = 250;

export function createNotepadReaction(deps: NotepadReactionDeps): NotepadReaction {
  let token = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  let ready = false;
  let asked = false;
  let disposed = false;

  const ask = (): void => {
    if (!ready || !deps.canPerform()) return;
    asked = true;
    deps.setNotepad(true);
  };

  const reset = (): void => {
    token += 1;
    ready = false;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const off = deps.onLineChange((line) => {
    if (disposed) return;
    reset();
    if (asked) {
      asked = false;
      deps.setNotepad(false);
    }
    if (line?.look !== "paper") return;
    const mine = token;
    timer = setInterval(() => {
      if (token === mine) ask();
    }, NOTEPAD_RECHECK_MS);
    deps.preload().then(
      () => {
        if (disposed || token !== mine) return;
        ready = true;
        ask();
      },
      (err) => {
        if (disposed || token !== mine) return;
        reset();
        log.warn("preload_failed", { error: String(err) });
      },
    );
  });

  return {
    bubbleLook: () => (deps.taped() ? "paper" : "cloud"),
    dispose() {
      disposed = true;
      off();
      reset();
      if (asked) {
        asked = false;
        deps.setNotepad(false);
      }
    },
  };
}
