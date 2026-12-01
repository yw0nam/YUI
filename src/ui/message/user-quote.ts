/**
 * User quote — the user's own message on the speech bubble's first line.
 *
 * Pure renderer — firing ≠ judgment: it draws the message the dispatcher admitted and holds the
 * bubble open while that turn runs. What the reply is, and whether there is one, is the backend's.
 */
import type { UserQuote } from "../../io/bridge/message/message-bridge";
import { subscribe as subscribeLocale, t } from "../i18n";
import type { SpeechBubble } from "./speech-bubble";

const MIC_ICON =
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">` +
  `<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;

interface UserQuoteOptions {
  /** The quote slot inside the bubble's box; the bubble hides it when the quote no longer applies. */
  el: HTMLElement;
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

export function createUserQuote({ el, bubble, lead }: UserQuoteOptions): UserQuoteLine {
  el.innerHTML = `<span class="yui-bubble__quote-who"></span><span class="yui-bubble__quote-skill" hidden></span><span class="yui-bubble__quote-text"></span><span class="yui-bubble__quote-threads"></span>`;
  const whoEl = el.querySelector<HTMLElement>(".yui-bubble__quote-who")!;
  const skillEl = el.querySelector<HTMLElement>(".yui-bubble__quote-skill")!;
  const textEl = el.querySelector<HTMLElement>(".yui-bubble__quote-text")!;
  const threadsEl = el.querySelector<HTMLElement>(".yui-bubble__quote-threads")!;
  let shown: UserQuote | null = null;

  function renderWho(): void {
    whoEl.innerHTML = shown?.via === "voice" ? MIC_ICON : "";
    whoEl.append(shown && lead ? lead(shown) : t("bubble.you"));
  }

  function renderThreads(): void {
    threadsEl.replaceChildren(
      ...(shown?.threads ?? []).map((title) => {
        const chip = document.createElement("span");
        chip.className = "yui-bubble__quote-thread";
        chip.textContent = t("bubble.quote_thread", { title });
        return chip;
      }),
    );
  }

  function quoteText(quote: UserQuote): string {
    const attached = quote.images > 0 ? t("bubble.quote_attached", { count: quote.images }) : "";
    if (quote.text === "") return attached;
    return attached ? `${quote.text} (${attached})` : quote.text;
  }

  function show(quote: UserQuote): void {
    shown = quote;
    // The slot may hold source lines, so the spans are put back.
    el.classList.remove("is-sources");
    el.replaceChildren(whoEl, skillEl, textEl, threadsEl);
    // Hold first, so the reveal keeps the slot.
    bubble.holdForTurn(true);
    bubble.reveal({ clearSpeech: true });
    renderWho();
    skillEl.textContent = quote.skill ? `/${quote.skill}` : "";
    skillEl.hidden = !quote.skill;
    textEl.textContent = quoteText(quote);
    renderThreads();
    el.hidden = false;
    bubble.measure();
  }

  function settle(): void {
    bubble.holdForTurn(false);
    bubble.release(!el.hidden);
  }

  function clear(): void {
    el.hidden = true;
    bubble.holdForTurn(false);
    bubble.release(false);
    bubble.measure();
  }

  // Surfaces aren't remounted on locale change, so the label and the chips are (re)applied here.
  renderWho();
  const unsubscribeLocale = subscribeLocale(() => {
    renderWho();
    renderThreads();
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
