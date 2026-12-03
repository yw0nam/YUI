/**
 * Trigger line — why she spoke, on the bubble's first line.
 *
 * Pure renderer — firing ≠ judgment: it draws the line the dispatcher handed over and holds the
 * bubble open for the turn. The reply that follows is the backend's.
 */
import type { QuoteSlot } from "./quote-slot";
import type { SpeechBubble } from "./speech-bubble";

export function createTriggerLine({
  slot,
  bubble,
}: {
  slot: QuoteSlot;
  bubble: Pick<SpeechBubble, "holdForTurn" | "measure">;
}): { show(text: string): void } {
  return {
    show(text) {
      // Hold first: the speech that just started owns the reveal, and the hold keeps the slot through it.
      bubble.holdForTurn(true);
      slot.set({ kind: "trigger", text });
      slot.el.hidden = false;
      bubble.measure();
    },
  };
}
