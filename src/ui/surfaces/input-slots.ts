/** The input slots and speech bubble share the input's anchor and lift line. */

import { shiftOf } from "../chips/fit-sheet";
import type { SpeechBubble } from "../message/speech-bubble";

type BubbleLift = Pick<SpeechBubble, "liftAboveInput" | "resetPosition">;

const px = (value: number | null): string => (value === null ? "" : `${value}px`);

/** Lifts the bubble above the input and sets the shared line for the slots and Ask chip clearance. */
export function liftWithInputSlots(root: HTMLElement, bubble: BubbleLift): BubbleLift {
  return {
    liftAboveInput(offsetPx) {
      bubble.liftAboveInput(offsetPx);
      root.style.setProperty("--yui-input-slot-bottom", px(offsetPx));
    },
    resetPosition() {
      bubble.resetPosition();
      root.style.setProperty("--yui-input-slot-bottom", px(null));
    },
  };
}

/** Sets the shared anchor for the input, its slots, and the bubble’s Ask chip clearance. */
export function anchorWithInputSlots(
  root: HTMLElement,
  setInputAnchor: (bottomPx: number | null) => void,
): (bottomPx: number | null) => void {
  return (bottomPx) => {
    root.style.setProperty("--yui-input-bottom", px(bottomPx));
    setInputAnchor(bottomPx);
  };
}

/** Slides the bubble between its settled anchors when the Ask chip appears or leaves. */
export function attachAskChipClearance(
  slot: HTMLElement,
  bubble: HTMLElement,
  layer: HTMLElement,
): () => void {
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let movement: Animation | undefined;

  function update(): void {
    const occupied = slot.querySelector(".yui-askchip:not([hidden])") !== null;
    if (bubble.hasAttribute("data-clears-ask-chip") === occupied) return;
    const animate = !reducedMotion?.matches && bubble.classList.contains("is-visible");
    const before = animate ? Number.parseFloat(getComputedStyle(bubble).bottom) : 0;
    const shift = animate && movement ? shiftOf(getComputedStyle(layer).transform) : 0;
    // On the bubble itself: WKWebView does not restyle it for a :has() over the slot.
    bubble.toggleAttribute("data-clears-ask-chip", occupied);
    movement?.cancel();
    if (!animate) return;

    const style = getComputedStyle(bubble);
    const offset = Number.parseFloat(style.bottom) - before + shift;
    if (!Number.isFinite(offset) || offset === 0) return;
    movement = layer.animate([{ transform: `translateY(${offset}px)` }, { transform: "none" }], {
      duration: Number.parseFloat(style.getPropertyValue("--yui-dur")),
      easing: style.getPropertyValue("--yui-ease").trim(),
    });
  }

  function reduce(): void {
    if (reducedMotion?.matches) movement?.cancel();
  }

  const observer = new MutationObserver(update);
  observer.observe(slot, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["hidden"],
  });
  reducedMotion?.addEventListener?.("change", reduce);
  return () => {
    observer.disconnect();
    reducedMotion?.removeEventListener?.("change", reduce);
    movement?.cancel();
  };
}
