/** The speech bubble's line state: active, streaming, held and dismissed flags with her line's look. */

import { isInProgress, type LineProgress } from "./voice-only";

export type BubbleLook = "cloud" | "paper";

export interface SpeechLine {
  isActive(): boolean;
  isStreaming(): boolean;
  isDeferred(): boolean;
  isVoiced(): boolean;
  isDismissed(): boolean;
  isTurnHeld(): boolean;
  isKeptOpen(): boolean;
  look(): BubbleLook | null;
  progress(): LineProgress;
  isInProgress(): boolean;
  begin(): void;
  restore(state: { finished: boolean; deferred: boolean; voiced: boolean }): void;
  holdReveal(): void;
  releaseReveal(): void;
  dropSpeech(): void;
  endStream(defer: boolean): void;
  finishPlayback(played: boolean): void;
  reset(): void;
  dismiss(): void;
  keepOpen(on: boolean): void;
  /** Returns true when it cleared a held-open look, so the caller syncs. */
  holdTurn(on: boolean): boolean;
  setLook(look: BubbleLook | null): void;
  markHeldCleared(): void;
}

export function createSpeechLine(): SpeechLine {
  // Separate line lifecycle from visibility so Voice only keeps quote/text/sr state while hidden.
  let speechActive = false;
  let streaming = false;
  // Whether the fade is being held by endSpeech({ defer:true }) — finishSpeech() releases it.
  let deferred = false;
  // Whether at least one clip actually played for this line; voiced lines hold dwell, unvoiced lines hold reading time.
  let voiced = false;
  // Whether the user dismissed this utterance — the rest of its stream stays hidden.
  let dismissed = false;
  // Whether revealed content other than speech is still arriving — the previous reply's end arms no dwell meanwhile.
  let revealHeld = false;
  // Whether a turn the user started is still running — the bubble arms no dwell meanwhile.
  let turnHeld = false;
  // Whether the backlog shows — the bubble arms no dwell meanwhile.
  let keptOpen = false;
  // Look of her line on the bubble, null when no line of hers is on it.
  let lineLook: BubbleLook | null = null;
  // Whether a held quote reveal cleared her occupying line and no line of hers has begun since.
  let heldLineCleared = false;

  const progress = (): LineProgress => ({ streaming, deferred, turnHeld, revealHeld });
  const setLook = (next: BubbleLook | null): void => {
    lineLook = next;
    heldLineCleared = false;
  };

  return {
    isActive: () => speechActive,
    isStreaming: () => streaming,
    isDeferred: () => deferred,
    isVoiced: () => voiced,
    isDismissed: () => dismissed,
    isTurnHeld: () => turnHeld,
    isKeptOpen: () => keptOpen,
    look: () => lineLook,
    progress,
    isInProgress: () => isInProgress(progress()),
    begin() {
      speechActive = true;
      streaming = true;
      deferred = false;
      voiced = false;
      dismissed = false;
      revealHeld = false;
      keptOpen = false;
    },
    restore({ finished, deferred: nextDeferred, voiced: nextVoiced }) {
      speechActive = true;
      streaming = !finished;
      deferred = nextDeferred;
      voiced = nextVoiced;
      dismissed = false;
    },
    holdReveal() {
      revealHeld = true;
    },
    releaseReveal() {
      revealHeld = false;
    },
    dropSpeech() {
      speechActive = false;
      streaming = false;
      voiced = false;
    },
    endStream(defer) {
      streaming = false;
      deferred = defer;
    },
    finishPlayback(played) {
      deferred = false;
      voiced = played;
    },
    reset() {
      speechActive = false;
      streaming = false;
      deferred = false;
      turnHeld = false;
      keptOpen = false;
    },
    dismiss() {
      dismissed = true;
    },
    keepOpen(on) {
      keptOpen = on;
    },
    holdTurn(on) {
      turnHeld = on;
      if (!on && heldLineCleared) {
        setLook(null);
        return true;
      }
      return false;
    },
    setLook,
    markHeldCleared() {
      heldLineCleared = true;
    },
  };
}
