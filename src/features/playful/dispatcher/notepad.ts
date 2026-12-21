/** The Notepad's rule: she holds it while a paper line occupies her bubble and she can perform. */

import type { CharacterAvailability } from "../../../ambient/availability/character-availability";
import { createLogger } from "../../../logger";
import { NOTEPAD_CLIP_IDS, type Renderer } from "../../../renderer";
import type { BubbleLook } from "../../../ui/message/speech-bubble";

const log = createLogger("notepad");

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

/** How often the Notepad rule reads again: short enough to raise right after a motion ends and lower right after the tape leaves; the Mouth tape reads at the same pace. */
const NOTEPAD_RECHECK_MS = 250;

export function createNotepadReaction(deps: NotepadReactionDeps): NotepadReaction {
  let token = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  let asked = false;

  const preload = (): Promise<void> =>
    Promise.all(NOTEPAD_CLIP_IDS.map((id) => deps.renderer.preloadMotion(id))).then(() => {});

  const askOff = (): void => {
    if (!asked) return;
    asked = false;
    deps.renderer.setNotepad(false);
  };

  const reset = (): void => {
    token += 1;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const read = (mine: number): void => {
    if (token !== mine) return;
    if (!deps.renderer.isMouthTaped()) {
      askOff();
      return;
    }
    if (!deps.availability.isStanding() || !deps.availability.isInTurnBodyFree()) return;
    preload().then(
      () => {
        if (token !== mine) return;
        if (!deps.renderer.isMouthTaped()) {
          askOff();
          return;
        }
        asked = true;
        deps.renderer.setNotepad(true);
      },
      (err) => {
        if (token !== mine) return;
        reset();
        log.warn("preload_failed", { error: String(err) });
      },
    );
  };

  const off = deps.onLineChange((line) => {
    reset();
    askOff();
    if (line?.look !== "paper") return;
    const mine = token;
    read(mine);
    timer = setInterval(() => read(mine), NOTEPAD_RECHECK_MS);
  });

  return {
    bubbleLook: () => (deps.renderer.isMouthTaped() ? "paper" : "cloud"),
    holding: () => (deps.renderer.isNotepadHeld() ? "notepad" : null),
    dispose() {
      off();
      reset();
      askOff();
    },
  };
}
