/**
 * Reasoning disclosure — the backend's reasoning folded at the top of the speech bubble, under the quoted line.
 *
 * Pure renderer — firing ≠ judgment: this only *draws* the state the store holds. The disclosure
 * starts closed, the summary toggles it, and every finalized render closes it. The text is never
 * spoken and never stored.
 */

import { createElement } from "react";
import type { ReasoningStore } from "../../io/bridge/reasoning/reasoning-store";
import { getLocale, subscribe as subscribeLocale } from "../i18n";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type ReasoningDisclosureDraw, ReasoningDisclosureView } from "./reasoning-disclosure-view";
import type { SpeechBubble } from "./speech-bubble";

/** The reasoning state as the disclosure reads it — the message window's mirror of the pet window's store. */
export type ReasoningSource = Pick<ReasoningStore, "get" | "subscribe">;

interface ReasoningDisclosureOptions {
  /** The speech text; the disclosure goes in right before it, under the quoted line. */
  before: HTMLElement;
  source: ReasoningSource;
  /** Revealed at a cycle's start, released at its end, re-measured as the disclosure changes height. */
  bubble: Pick<SpeechBubble, "reveal" | "release" | "measure">;
}

export function createReasoningDisclosure({ before, source, bubble }: ReasoningDisclosureOptions): {
  dispose(): void;
} {
  const el = document.createElement("details");
  el.className = "yui-bubble__think";
  el.hidden = true;
  before.before(el);

  const draw = createDrawStore<ReasoningDisclosureDraw>({
    text: "",
    live: false,
    locale: getLocale(),
  });
  const view = mountReactRoot(el, createElement(ReasoningDisclosureView, { store: draw }), {
    name: "reasoning-disclosure",
  });
  const textEl = el.querySelector<HTMLElement>(".yui-bubble__think-text")!;
  let prevLive = false;

  function render(state: { text: string; live: boolean }): void {
    const cycleStart = !prevLive && state.live;
    const cycleEnd = prevLive && !state.live;
    prevLive = state.live;
    el.hidden = state.text === "";
    draw.set({ text: state.text, live: state.live });
    if (cycleStart) bubble.reveal();
    else if (!state.live) el.open = false;
    if (state.live) textEl.scrollTop = textEl.scrollHeight;
    bubble.measure();
    if (cycleEnd) bubble.release(state.text !== "");
  }

  // Surfaces aren't remounted on locale change, so the label re-renders here — a store bump that
  // never runs the cycle handler, so it resets no open the user chose.
  const unsubscribeLocale = subscribeLocale((locale) => draw.set({ locale }));
  const onToggle = (): void => bubble.measure();
  el.addEventListener("toggle", onToggle);
  const unsubscribeSource = source.subscribe(render);
  render(source.get());

  return {
    dispose(): void {
      el.removeEventListener("toggle", onToggle);
      unsubscribeSource();
      unsubscribeLocale();
      view.unmount();
      el.remove();
    },
  };
}
