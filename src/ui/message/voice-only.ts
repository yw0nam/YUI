/** Voice only visibility decisions for the character window's speech bubble. */

import type { PlaybackOutcome } from "../../contract";
import type { BubbleDisplay } from "../../settings/appearance/bubble-display-settings";

export interface LineProgress {
  streaming: boolean;
  deferred: boolean;
  turnHeld: boolean;
  revealHeld: boolean;
}

export interface VoiceOnlyContext {
  mode: BubbleDisplay;
  voiceAvailable: boolean;
}

export interface VoiceOnlyModeChangeInput extends VoiceOnlyContext {
  progress: LineProgress;
  hasActions: boolean;
  hasLinkOrBlock: boolean;
  backlogOpen: boolean;
}

export type VoiceOnlyDecision = "hide" | "reveal" | "none";

export interface VoiceOnlyVisibility {
  /** True while the current turn or reply is visually suppressed by Voice only. */
  isHidden(): boolean;
  /** Starts a speech line, resetting the reveal guard, and returns whether it starts hidden. */
  beginLine(ctx: VoiceOnlyContext & { alwaysShow: boolean }): boolean;
  /** Starts a non-speech reveal (quote or reasoning) and returns whether it stays hidden. */
  beginReveal(ctx: VoiceOnlyContext & { clearSpeech: boolean }): boolean;
  /** Reveals a hidden reply when a trigger (actions or a rendered link) fires; true on transition. */
  revealIf(trigger: boolean): boolean;
  /** Resolves playback end: reveals on unvoiced or failed audio, otherwise keeps hidden. */
  onFinish(outcome?: PlaybackOutcome): "reveal" | "keep-hidden" | "none";
  /** Decides whether a live display-mode change hides an in-progress line or reveals a hidden one. */
  onModeChange(input: VoiceOnlyModeChangeInput): VoiceOnlyDecision;
  /** Drops the hidden flag without changing the reveal guard (e.g. pill-hover restore or idle release). */
  clearHidden(): void;
  /** Clears all per-line visibility state when the bubble hides or finishes receding. */
  reset(): void;
}

export const isInProgress = (p: LineProgress): boolean =>
  p.streaming || p.deferred || p.turnHeld || p.revealHeld;

const shouldSuppress = (ctx: VoiceOnlyContext): boolean =>
  ctx.mode === "voice_only" && ctx.voiceAvailable;

export function createVoiceOnlyVisibility(): VoiceOnlyVisibility {
  let hidden = false;
  // Stays true once a Voice only fallback rule revealed the line so a mode toggle cannot hide it again.
  let revealed = false;
  // Asides, greetings and app notices always show, even in Voice only.
  let alwaysShow = false;

  return {
    isHidden: () => hidden,
    beginLine({ alwaysShow: nextAlways, mode, voiceAvailable }) {
      alwaysShow = nextAlways;
      revealed = false;
      hidden = !alwaysShow && shouldSuppress({ mode, voiceAvailable });
      return hidden;
    },
    beginReveal({ clearSpeech, mode, voiceAvailable }) {
      if (clearSpeech) {
        alwaysShow = false;
        revealed = false;
      }
      hidden = !alwaysShow && !revealed && shouldSuppress({ mode, voiceAvailable });
      return hidden;
    },
    revealIf(trigger) {
      if (!hidden || !trigger) return false;
      hidden = false;
      revealed = true;
      return true;
    },
    onFinish(outcome) {
      if (!hidden) return "none";
      if (outcome?.played !== true || outcome?.failed === true) {
        hidden = false;
        revealed = true;
        return "reveal";
      }
      return "keep-hidden";
    },
    onModeChange({ mode, voiceAvailable, progress, hasActions, hasLinkOrBlock, backlogOpen }) {
      if (mode !== "voice_only") {
        if (hidden && isInProgress(progress)) {
          hidden = false;
          revealed = true;
          return "reveal";
        }
        return "none";
      }
      if (
        !hidden &&
        isInProgress(progress) &&
        !revealed &&
        !alwaysShow &&
        voiceAvailable &&
        !hasActions &&
        !hasLinkOrBlock &&
        !backlogOpen
      ) {
        hidden = true;
        return "hide";
      }
      return "none";
    },
    clearHidden() {
      hidden = false;
    },
    reset() {
      hidden = false;
      revealed = false;
      alwaysShow = false;
    },
  };
}
