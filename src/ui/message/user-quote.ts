/**
 * User quote — the user's own message on the speech bubble's first line.
 *
 * Pure renderer — firing ≠ judgment: it draws the message the dispatcher admitted and holds the
 * bubble open while that turn runs. What the reply is, and whether there is one, is the backend's.
 */
import type { UserQuote } from "../../io/bridge/message/message-bridge";
import { subscribe as subscribeLocale, t } from "../i18n";
import type { QuoteSlot } from "./quote-slot";
import type { SpeechBubble } from "./speech-bubble";

interface UserQuoteOptions {
  /** The bubble's quote slot; its content and the `is-sources` class are drawn through it. */
  slot: QuoteSlot;
  bubble: Pick<SpeechBubble, "reveal" | "release" | "measure" | "holdForTurn">;
  /** The label that leads the line; "You" without it. */
  lead?: (quote: UserQuote) => string;
}

export interface UserQuoteLine {
  /** A turn the user started was admitted: the line shows, the previous reply's text goes, the bubble holds. */
  show(quote: UserQuote): void;
  /** The quoted turn is over: the line stays, the hold drops, the bubble takes its dwell or hides when it shows nothing else. */
  settle(): void;
  /** The quoted turn ended before any reply: the line goes, the hold drops, the bubble hides when it shows nothing else. */
  clear(): void;
  dispose(): void;
}

export function createUserQuote({ slot, bubble, lead }: UserQuoteOptions): UserQuoteLine {
  let shown: UserQuote | null = null;
  let text = "";

  function quoteText(quote: UserQuote): string {
    const attached = quote.images > 0 ? t("bubble.quote_attached", { count: quote.images }) : "";
    if (quote.text === "") return attached;
    return attached ? `${quote.text} (${attached})` : quote.text;
  }

  function draw(quote: UserQuote): void {
    slot.set({ kind: "user", quote, lead: lead ? lead(quote) : t("bubble.you"), text });
  }

  function show(quote: UserQuote): void {
    shown = quote;
    text = quoteText(quote);
    // The whole quote goes in one render: the slot may hold source lines, which it replaces outright.
    draw(quote);
    // Hold first, so the reveal keeps the slot.
    bubble.holdForTurn(true);
    bubble.reveal({ clearSpeech: true });
    slot.el.hidden = false;
    bubble.measure();
  }

  function settle(): void {
    bubble.holdForTurn(false);
    bubble.release(!slot.el.hidden);
  }

  function clear(): void {
    slot.el.hidden = true;
    bubble.holdForTurn(false);
    bubble.release(false);
    bubble.measure();
  }

  // Surfaces aren't remounted on locale change, so the label and the chips are (re)applied here,
  // while the slot still draws this quote.
  const unsubscribeLocale = subscribeLocale(() => {
    if (shown && slot.kind() === "user") draw(shown);
  });

  return {
    show,
    settle,
    clear,
    dispose(): void {
      unsubscribeLocale();
    },
  };
}
