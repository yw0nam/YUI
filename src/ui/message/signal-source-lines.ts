/**
 * Signal source lines — the signal groups a turn ran with, in the bubble's quote slot.
 *
 * Pure renderer — firing ≠ judgment: it draws the groups the dispatcher handed over and holds the
 * bubble open for the turn. The reply that follows is the backend's.
 */
import type { SourceLine } from "../../io/bridge/message/message-bridge";
import type { QuoteSlot } from "./quote-slot";
import type { SpeechBubble } from "./speech-bubble";

// Two lines keep the slot under a four-line reply inside the bubble's 34vh cap; the rest fold into "+N more".
const MAX_LINES = 2;

export function createSignalSourceLines({
  slot,
  bubble,
}: {
  slot: QuoteSlot;
  bubble: Pick<SpeechBubble, "holdForTurn" | "measure">;
}): { show(lines: SourceLine[]): void } {
  return {
    show(lines) {
      // Hold first: the speech that just started owns the reveal, and the hold keeps the slot through it.
      bubble.holdForTurn(true);
      slot.set({
        kind: "sources",
        lines: lines.slice(0, MAX_LINES),
        more: Math.max(0, lines.length - MAX_LINES),
      });
      slot.el.hidden = false;
      bubble.measure();
    },
  };
}
