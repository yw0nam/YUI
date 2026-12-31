/** The input slots and speech bubble share the input's anchor and lift line. */

import { shiftOf } from "../chips/fit-sheet";
import { readDurationMs } from "../fade-out/read-duration-ms";

export interface BubbleLift {
  liftAboveInput(totalOffsetPx: number, animate?: boolean): void;
  resetPosition(): void;
}

const px = (value: number | null): string => (value === null ? "" : `${value}px`);

/** Sets the shared anchor for the input, its slots, and the bubble's Ask chip clearance. Never glides. */
export function anchorWithInputSlots(
  root: HTMLElement,
  setInputAnchor: (bottomPx: number | null) => void,
): (bottomPx: number | null) => void {
  return (bottomPx) => {
    root.style.setProperty("--yui-input-bottom", px(bottomPx));
    setInputAnchor(bottomPx);
  };
}

/**
 * One transaction for everything that moves the bubble over the input: the Ask chip's clearance
 * and the lift above an open composer (summon, field growth, dismiss). A settled change glides the
 * clearance layer from the old bottom, so the bubble travels instead of jumping. A live anchor tick
 * settles without a glide, and a no-op leaves a running glide alone.
 */
export function attachAskChipClearance(
  slot: HTMLElement,
  bubbleEl: HTMLElement,
  layer: HTMLElement,
  root: HTMLElement,
  lift: BubbleLift,
): BubbleLift & { cancel(): void; dispose(): void } {
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let movement: Animation | undefined;

  function canGlide(): boolean {
    return (
      !reducedMotion?.matches &&
      !root.classList.contains("yui-ui--message") &&
      !bubbleEl.hidden &&
      bubbleEl.classList.contains("is-visible") &&
      !bubbleEl.hasAttribute("data-cmd-aside") &&
      typeof layer.animate === "function"
    );
  }

  function glide(mutate: () => boolean, animate = true): void {
    const allowed = canGlide();
    const glides = animate && allowed;
    const before = glides ? Number.parseFloat(getComputedStyle(bubbleEl).bottom) : 0;
    const shift = glides && movement ? shiftOf(getComputedStyle(layer).transform) : 0;
    // A change that settles nothing is no news to a glide already running.
    if (!mutate()) return;
    if (!allowed) {
      movement?.cancel();
      movement = undefined;
      return;
    }
    // A live anchor tick settles the new geometry and lets a running glide travel on.
    if (!glides) return;

    movement?.cancel();
    const style = getComputedStyle(bubbleEl);
    const offset = Number.parseFloat(style.bottom) - before + shift;
    if (!Number.isFinite(offset) || offset === 0) {
      movement = undefined;
      return;
    }
    const anim = layer.animate([{ transform: `translateY(${offset}px)` }, { transform: "none" }], {
      duration: readDurationMs(bubbleEl, "--yui-dur") ?? 200,
      easing: style.getPropertyValue("--yui-ease").trim() || "ease-out",
    });
    movement = anim;
    const clear = (): void => {
      if (movement === anim) movement = undefined;
    };
    anim.finished.then(clear, clear);
  }

  function liftAboveInput(totalOffsetPx: number, animate = true): void {
    glide(() => {
      const lifted = bubbleEl.classList.contains("is-above-input");
      const bottom = bubbleEl.style.getPropertyValue("--yui-bubble-bottom");
      const slotBottom = root.style.getPropertyValue("--yui-input-slot-bottom");
      lift.liftAboveInput(totalOffsetPx);
      root.style.setProperty("--yui-input-slot-bottom", px(totalOffsetPx));
      return !(lifted && bottom === `${totalOffsetPx}px` && slotBottom === `${totalOffsetPx}px`);
    }, animate);
  }

  function resetPosition(): void {
    glide(() => {
      const lifted = bubbleEl.classList.contains("is-above-input");
      const bottom = bubbleEl.style.getPropertyValue("--yui-bubble-bottom");
      const slotBottom = root.style.getPropertyValue("--yui-input-slot-bottom");
      lift.resetPosition();
      root.style.setProperty("--yui-input-slot-bottom", px(null));
      return lifted || bottom !== "" || slotBottom !== "";
    });
  }

  function updateAskChip(): void {
    const occupied =
      slot.querySelector(".yui-askchip:not([hidden]), .yui-artifact-chip:not([hidden])") !== null;
    glide(() => {
      if (bubbleEl.hasAttribute("data-clears-ask-chip") === occupied) return false;
      bubbleEl.toggleAttribute("data-clears-ask-chip", occupied);
      return true;
    });
  }

  function cancel(): void {
    movement?.cancel();
    movement = undefined;
  }

  const askChipObserver = new MutationObserver(updateAskChip);
  askChipObserver.observe(slot, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["hidden"],
  });

  // A hide, an aside or reduced motion drops a glide in flight before it can leave a stale transform.
  const invalidation = new MutationObserver(() => {
    if (!canGlide()) cancel();
  });
  invalidation.observe(bubbleEl, {
    attributes: true,
    attributeFilter: ["hidden", "class", "data-cmd-aside"],
  });
  reducedMotion?.addEventListener?.("change", cancel);

  return {
    liftAboveInput,
    resetPosition,
    cancel,
    dispose() {
      askChipObserver.disconnect();
      invalidation.disconnect();
      reducedMotion?.removeEventListener?.("change", cancel);
      cancel();
    },
  };
}
