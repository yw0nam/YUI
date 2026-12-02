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
