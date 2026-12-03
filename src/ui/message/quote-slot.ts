/**
 * Quote slot — the bubble's first line, the one React root its three writers draw through.
 *
 * Pure renderer — firing ≠ judgment: it draws the user's quoted message, the signal groups a
 * turn ran with, or why she spoke. What is said, and whether she speaks, is the backend's.
 */
import { createElement } from "react";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type QuoteSlotDraw, QuoteSlotView } from "./quote-slot-view";

export interface QuoteSlot {
  /** The bubble's quote element; its `hidden` stays with the writers and the bubble. */
  el: HTMLElement;
  /** The kind drawn now, so a writer's locale refresh leaves another kind's content alone. */
  kind(): QuoteSlotDraw["kind"];
  set(draw: QuoteSlotDraw): void;
  dispose(): void;
}

export function createQuoteSlot(el: HTMLElement): QuoteSlot {
  const draw = createDrawStore<QuoteSlotDraw>({ kind: "empty" });
  const view = mountReactRoot(el, createElement(QuoteSlotView, { store: draw }), {
    name: "quote-slot",
  });
  return {
    el,
    kind: () => draw.get().kind,
    set(next) {
      el.classList.toggle("is-sources", next.kind === "sources" || next.kind === "trigger");
      draw.set(next);
    },
    dispose(): void {
      view.unmount();
    },
  };
}
