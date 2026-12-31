/** The speech bubble's line state: active, streaming, deferred, voiced, dismissed, the turn and reveal holds, the open backlog, and her line's look. */

import type { UtteranceIdentity } from "../../contract";

export type BubbleLook = "cloud" | "paper";

export interface LineProgress {
  streaming: boolean;
  deferred: boolean;
  turnHeld: boolean;
  revealHeld: boolean;
}

export const isInProgress = (p: LineProgress): boolean =>
  p.streaming || p.deferred || p.turnHeld || p.revealHeld;

export interface SpeechLine {
  isActive(): boolean;
  isStreaming(): boolean;
  isDeferred(): boolean;
  isVoiced(): boolean;
  isDismissed(): boolean;
  isTurnHeld(): boolean;
  isKeptOpen(): boolean;
  look(): BubbleLook | null;
  /** The utterance the line belongs to; null for a line with none and once the line is gone. */
  identity(): UtteranceIdentity | null;
  /** Streaming, deferred, turn held and reveal held: the flags a line's progress is made of. */
  progress(): LineProgress;
  /** True while streaming, deferred, turn held or reveal held. */
  isInProgress(): boolean;
  /** Starts a line: active and streaming on; deferred, voiced, dismissed, the reveal hold and the backlog off. */
  begin(identity: UtteranceIdentity | null): void;
  /** Restores active, streaming, deferred, voiced and the identity from a parked line; dismissal clears, the holds and look stay. */
  restore(state: {
    finished: boolean;
    deferred: boolean;
    voiced: boolean;
    identity: UtteranceIdentity | null;
  }): void;
  holdReveal(): void;
  releaseReveal(): void;
  /** Ends active, streaming, voiced and the identity; the look stays while a held turn still occupies the bubble. */
  dropSpeech(occupying: boolean): void;
  /** Ends streaming and sets whether the fade is deferred for playback. */
  endStream(defer: boolean): void;
  /** Ends the deferred hold and sets whether a clip played. */
  finishPlayback(played: boolean): void;
  /** Ends the line and its identity, the turn hold and the open backlog; the look, voiced, dismissed and the reveal hold stay. */
  reset(): void;
  dismiss(): void;
  keepOpen(on: boolean): void;
  /** Turning the hold off ends a line that a held reveal cleared, and returns true then so the caller syncs. */
  holdTurn(on: boolean): boolean;
  /** Sets her line's look and drops any held-clear. */
  setLook(look: BubbleLook | null): void;
  endLook(): void;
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
  let lineIdentity: UtteranceIdentity | null = null;

  const progress = (): LineProgress => ({ streaming, deferred, turnHeld, revealHeld });
  const setLook = (next: BubbleLook | null): void => {
    lineLook = next;
    heldLineCleared = false;
  };
  const endLook = (): void => {
    setLook(null);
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
    identity: () => lineIdentity,
    progress,
    isInProgress: () => isInProgress(progress()),
    begin(identity) {
      lineIdentity = identity;
      speechActive = true;
      streaming = true;
      deferred = false;
      voiced = false;
      dismissed = false;
      revealHeld = false;
      keptOpen = false;
    },
    restore({ finished, deferred: nextDeferred, voiced: nextVoiced, identity }) {
      lineIdentity = identity;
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
    dropSpeech(occupying) {
      lineIdentity = null;
      speechActive = false;
      streaming = false;
      voiced = false;
      if (turnHeld && occupying) {
        heldLineCleared = true;
      } else {
        endLook();
      }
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
      lineIdentity = null;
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
        endLook();
        return true;
      }
      return false;
    },
    setLook,
    endLook,
  };
}
