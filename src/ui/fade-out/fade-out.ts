/**
 * fade-out.ts — settle callback for elements that fade out before leaving the a11y tree.
 *
 * Surfaces drop `is-visible` to start the fade, then set `hidden` once it ends, so `hidden=true`
 * never cuts the transition off. The settle callback re-checks its own state, because a re-show
 * can land before the fade finishes.
 */

// Default fallback for environments where the transition never fires. A rAF (next frame ~16ms) is
// shorter than the fade (--yui-dur 200ms / -fast 140ms) and would cut it off, so the timer must
// exceed that ceiling. A caller whose own transition runs longer passes its
// own fallbackMs instead of raising this default for everyone.
const FADE_FALLBACK_MS = 400;

export interface FadeOutOptions {
  fallbackMs?: number;
  /** Ignore transitionend events bubbling from descendants. */
  selfOnly?: boolean;
}

/**
 * Runs `settle` once — on the element's opacity transitionend, or on the fallback timer.
 * Returns a cancel handle that calls off both without running `settle` (for a dispose landing mid-fade).
 */
export function afterFadeOut(
  el: HTMLElement,
  settle: () => void,
  opts: number | FadeOutOptions = FADE_FALLBACK_MS,
): () => void {
  const fallbackMs = typeof opts === "number" ? opts : (opts.fallbackMs ?? FADE_FALLBACK_MS);
  const selfOnly = typeof opts === "object" && opts.selfOnly === true;
  const fallback = setTimeout(run, fallbackMs);

  function run(): void {
    clearTimeout(fallback);
    el.removeEventListener("transitionend", onEnd);
    settle();
  }

  function onEnd(e: TransitionEvent): void {
    if (selfOnly && e.target !== el) return;
    if (e.propertyName === "opacity") run();
  }

  el.addEventListener("transitionend", onEnd);

  return function cancel(): void {
    clearTimeout(fallback);
    el.removeEventListener("transitionend", onEnd);
  };
}
