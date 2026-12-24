/**
 * Signal source lines — the signal groups a turn ran with, folded into one line of the bubble's quote slot.
 *
 * Pure renderer — firing ≠ judgment: it draws the groups the dispatcher handed over and holds the
 * bubble open for the turn. The reply that follows is the backend's.
 */
import type { SourceLine } from "../../io/bridge/message/message-bridge";
import type { QuoteSlot } from "./quote-slot";
import type { SpeechBubble } from "./speech-bubble";

export function createSignalSourceLines({
  slot,
  bubble,
}: {
  slot: QuoteSlot;
  bubble: Pick<SpeechBubble, "holdForTurn" | "measure">;
}): { show(lines: SourceLine[]): void } {
  return {
    show(lines) {
      const [first] = lines;
      if (!first) return;
      // Hold first: the speech that just started owns the reveal, and the hold keeps the slot through it.
      bubble.holdForTurn(true);
      slot.set({
        kind: "sources",
        line: first,
        more: lines.reduce((total, line) => total + 1 + (line.more ?? 0), -1),
      });
      slot.el.hidden = false;
      bubble.measure();
    },
  };
}
