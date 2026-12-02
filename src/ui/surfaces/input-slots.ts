/** The input slots and speech bubble share the input's anchor and lift line. */

import type { SpeechBubble } from "../message/speech-bubble";

type BubbleLift = Pick<SpeechBubble, "liftAboveInput" | "resetPosition">;

const px = (value: number | null): string => (value === null ? "" : `${value}px`);

/** Lifts the bubble over the open input and puts the slots on the same line; resetting drops them. */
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

/** Anchors the input and the slots to the same bottom line; null returns them to the default. */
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
    if (slot.hasAttribute("data-clears-bubble") === occupied) return;
    const before = layer.getBoundingClientRect().bottom;
    slot.toggleAttribute("data-clears-bubble", occupied);
    movement?.cancel();
    if (reducedMotion?.matches || !bubble.classList.contains("is-visible")) return;
    const offset = before - layer.getBoundingClientRect().bottom;
    if (offset === 0) return;

    const style = getComputedStyle(bubble);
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
  reducedMotion?.addEventListener("change", reduce);
  return () => {
    observer.disconnect();
    reducedMotion?.removeEventListener("change", reduce);
    movement?.cancel();
  };
}
