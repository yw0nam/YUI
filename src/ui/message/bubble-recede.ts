/** Recede and Backlog-pill restore controller for the character window's speech bubble. */

import { afterFadeOut } from "../fade-out/fade-out";

const RECEDE_CLASSES = ["is-receding", "is-receded", "is-restored", "is-dismissing"] as const;
const SPEECH_CLASSES = ["is-visible", "is-streaming", "is-held", ...RECEDE_CLASSES] as const;

/** Clears all speech-visibility and recede classes from the bubble wrapper. */
export function clearBubbleClasses(el: HTMLElement): void {
  el.classList.remove(...SPEECH_CLASSES);
}

/** Clears only recede/restore/dismiss classes, leaving visibility and streaming intact. */
export function clearRecedeClasses(el: HTMLElement): void {
  el.classList.remove(...RECEDE_CLASSES);
}

type Phase = "idle" | "receding" | "caught" | "receded" | "restored-held" | "restored-dwelling";

export interface BubbleRecede {
  /** Wires the Backlog check that decides whether a settled recede keeps the pill alone. */
  setHasBacklog(fn: () => boolean): void;
  /** True while the 700ms recede fade is in flight. */
  isReceding(): boolean;
  /** True while pointer or focus holds a caught or restored bubble open. */
  isHeld(): boolean;
  /** True while the bubble is in its pill-only receded state. */
  isReceded(): boolean;
  /** Starts the 700ms recede transition while keeping hit-testing live. */
  start(): void;
  /** Enters the pill-only receded state if the session has lines; returns true when kept. */
  enterPill(): boolean;
  /** Catches a recede mid-fade or restores the recent reply from the receded pill. */
  catch(canRestore: boolean): boolean;
  /** Releases the pointer/focus hold once both have left the bubble. */
  releasePointer(): void;
  /** Cancels an in-flight recede when the backlog opens. */
  onBacklogOpen(): void;
  /** Resolves backlog close: stay pill-only, return to pill, hide, or settle normally. */
  onBacklogClose(): "stay-receded" | "return-to-pill" | "hide" | "settle";
  /** Cancels any pending recede fade, clears recede state/classes, and returns whether a fade was running. */
  reset(): boolean;
  dispose(): void;
}

interface BubbleRecedeOptions {
  bubbleEl: HTMLElement;
  fallbackMs: number;
  /** Called once the recede fade settles without being caught or reset. */
  onSettle: () => void;
}

export function createBubbleRecede({
  bubbleEl,
  fallbackMs,
  onSettle,
}: BubbleRecedeOptions): BubbleRecede {
  let phase: Phase = "idle";
  let cancelFade: (() => void) | null = null;
  let hasBacklog: (() => boolean) | null = null;

  function cancelPendingFade(): boolean {
    if (!cancelFade) return false;
    cancelFade();
    cancelFade = null;
    return true;
  }

  function start(): void {
    if (!bubbleEl.classList.contains("is-visible")) return;
    phase = "receding";
    bubbleEl.classList.remove("is-restored");
    bubbleEl.classList.add("is-receding");
    cancelPendingFade();
    cancelFade = afterFadeOut(
      bubbleEl,
      () => {
        cancelFade = null;
        if (phase !== "receding") return;
        phase = "idle";
        onSettle();
      },
      { fallbackMs, selfOnly: true },
    );
  }

  function enterPill(): boolean {
    if (!hasBacklog?.()) return false;
    clearBubbleClasses(bubbleEl);
    bubbleEl.classList.add("is-receded");
    bubbleEl.hidden = false;
    phase = "receded";
    return true;
  }

  function catchRecede(canRestore: boolean): boolean {
    if (phase === "receding") {
      cancelPendingFade();
      bubbleEl.classList.remove("is-receding");
      bubbleEl.classList.add("is-restored");
      phase = "caught";
      return true;
    }
    if (phase === "receded" && canRestore) {
      bubbleEl.classList.remove("is-receded");
      bubbleEl.classList.add("is-visible", "is-restored");
      phase = "restored-held";
      return true;
    }
    return false;
  }

  function releasePointer(): void {
    if (phase === "caught") phase = "idle";
    else if (phase === "restored-held") phase = "restored-dwelling";
  }

  function onBacklogOpen(): void {
    if (phase !== "receding") return;
    cancelPendingFade();
    bubbleEl.classList.remove("is-receding");
    bubbleEl.classList.add("is-restored");
    phase = "idle";
  }

  function onBacklogClose(): "stay-receded" | "return-to-pill" | "hide" | "settle" {
    if (phase === "receded") return "stay-receded";
    if (phase === "restored-held" || phase === "restored-dwelling") {
      phase = "idle";
      return enterPill() ? "return-to-pill" : "hide";
    }
    return "settle";
  }

  function reset(): boolean {
    const wasFading = cancelPendingFade();
    phase = "idle";
    clearRecedeClasses(bubbleEl);
    return wasFading;
  }

  function dispose(): void {
    cancelPendingFade();
    phase = "idle";
  }

  return {
    setHasBacklog(fn) {
      hasBacklog = fn;
    },
    isReceding: () => phase === "receding",
    isHeld: () => phase === "caught" || phase === "restored-held",
    isReceded: () => phase === "receded",
    start,
    enterPill,
    catch: catchRecede,
    releasePointer,
    onBacklogOpen,
    onBacklogClose,
    reset,
    dispose,
  };
}
