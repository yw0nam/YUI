// @vitest-environment jsdom
import { within } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SourceLine } from "../../io/bridge/message/message-bridge";
import { setLocale } from "../i18n";
import { createQuoteSlot, type QuoteSlot } from "./quote-slot";
import { createSignalSourceLines } from "./signal-source-lines";
import { createUserQuote } from "./user-quote";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const line = (n: number): SourceLine => ({ delivery: "batched", source: "gh", text: `line ${n}` });
const slots: QuoteSlot[] = [];

function build() {
  const el = document.createElement("div");
  el.hidden = true;
  const slot = createQuoteSlot(el);
  slots.push(slot);
  const bubble = {
    holdForTurn: vi.fn(),
    measure: vi.fn(),
    reveal: vi.fn(),
    release: vi.fn(),
  };
  return { el, bubble, slot, sources: createSignalSourceLines({ slot, bubble }) };
}

afterEach(() => {
  act(() => {
    for (const slot of slots.splice(0)) slot.dispose();
  });
});

describe("createSignalSourceLines", () => {
  beforeEach(() => setLocale("en"));

  it("folds a bundle into its first title and a count, holding the bubble without revealing", () => {
    const { el, bubble, sources } = build();
    act(() => sources.show([line(1), line(2), line(3)]));

    expect(el.hidden).toBe(false);
    expect(within(el).queryByText("line 1")).not.toBeNull();
    expect(within(el).queryByText("+2")).not.toBeNull();
    expect(within(el).queryByText("line 2")).toBeNull();
    expect(bubble.holdForTurn).toHaveBeenCalledWith(true);
    expect(bubble.measure).toHaveBeenCalledTimes(1);
    expect(bubble.reveal).not.toHaveBeenCalled();
  });

  it("counts the news its batch left off the list, and gives one piece of news no count", () => {
    const { el, sources } = build();
    act(() => sources.show([{ ...line(1), more: 4 }, line(2)]));
    expect(within(el).queryByText("+5")).not.toBeNull();

    act(() => sources.show([line(1)]));
    expect(within(el).queryByText(/^\+/)).toBeNull();
  });

  it("hands the slot back to the user quote, which replaces the source lines outright", () => {
    const { el, bubble, slot, sources } = build();
    act(() => sources.show([line(1)]));
    const quote = createUserQuote({ slot, bubble });
    act(() => quote.show({ text: "hello", via: "text", images: 0 }));

    expect(el.classList.contains("is-sources")).toBe(false);
    expect(el.querySelector(".yui-signal-line")).toBeNull();
    expect(el.querySelector(".yui-bubble__quote-who")!.textContent).toBe("You");
    expect(el.querySelector(".yui-bubble__quote-text")!.textContent).toBe("hello");
  });
});
