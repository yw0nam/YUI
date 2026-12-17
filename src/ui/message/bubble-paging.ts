/** Bridges the speech-bubble pager to DOM measurement, paging classes, height floor and Voice-only re-measure. */

import type { SentencePlayback } from "../../contract/types";
import { renderMarkdownInline } from "../markdown/markdown";
import {
  type BubblePageClick,
  type BubblePageState,
  type BubblePages,
  type BubblePagesFitContext,
  type BubblePagesScheduler,
  type BubblePagesSnapshot,
  createBubblePages,
} from "./bubble-pages";

export interface BubblePagingSnapshot {
  readonly pager: BubblePagesSnapshot;
  readonly maxScrollHeight: number;
  readonly unmeasured: boolean;
  readonly entries: ReadonlyArray<readonly [string, number | undefined]>;
  readonly events: ReadonlyArray<SentencePlayback>;
  readonly ended: "none" | "defer" | "final";
}

export interface BubblePaging {
  begin(hovering: boolean): void;
  add(text: string, sentence?: number): void;
  playback(event: SentencePlayback): void;
  typed(): void;
  ended(opts?: { defer?: boolean }): void;
  pointer(over: boolean): void;
  click(): BubblePageClick;
  state(): BubblePageState;
  isPaged(): boolean;
  recordHeight(): void;
  syncClasses(): { paged: boolean; moreShown: boolean };
  clearClasses(): void;
  remeasure(hovering: boolean): boolean;
  stop(): void;
  snapshot(): BubblePagingSnapshot;
  restore(snapshot: BubblePagingSnapshot, hovering: boolean): void;
  dispose(): void;
}

interface BubblePagingOptions {
  bubbleEl: HTMLElement;
  bubbleScroll: HTMLElement;
  bubbleQuote: HTMLElement;
  measureEl: HTMLElement;
  onChange(state: BubblePageState): void;
}

// Subpixel rounding slack so a three-line floor at 140% text fits its computed max-height.
const MEASURE_SLACK_PX = 0.5;

const BROWSER_SCHEDULER: BubblePagesScheduler = {
  now: () => performance.now(),
  schedule(fn, ms) {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};

function readMaxHeight(el: HTMLElement): number {
  const value = Number.parseFloat(getComputedStyle(el).maxHeight);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function createBubblePaging({
  bubbleEl,
  bubbleScroll,
  bubbleQuote,
  measureEl,
  onChange,
}: BubblePagingOptions): BubblePaging {
  let maxScrollHeight = 0;
  let unmeasured = false;
  let entries: Array<readonly [string, number | undefined]> = [];
  let events: SentencePlayback[] = [];
  let endedMode: "none" | "defer" | "final" = "none";
  let silent = false;

  function canMeasure(): boolean {
    return !bubbleEl.hidden && bubbleScroll.offsetWidth > 0 && readMaxHeight(bubbleScroll) > 0;
  }

  function fits(raw: string, { first, clamped }: BubblePagesFitContext): boolean {
    const width = bubbleScroll.offsetWidth;
    const cap = readMaxHeight(bubbleScroll);
    if (bubbleEl.hidden || !(width > 0) || !(cap > 0)) {
      unmeasured = true;
      return true;
    }
    measureEl.style.width = `${width}px`;
    measureEl.classList.toggle("is-quote-tight", first && clamped);
    const parts: Node[] = [];
    if (first) {
      if (!bubbleQuote.hidden) {
        const quoteClone = bubbleQuote.cloneNode(true) as HTMLElement;
        quoteClone.hidden = false;
        parts.push(quoteClone);
      }
      const think = bubbleScroll.querySelector<HTMLElement>(".yui-bubble__think");
      if (think && !think.hidden) parts.push(think.cloneNode(true));
    }
    const textWrap = document.createElement("span");
    textWrap.className = "yui-bubble__text";
    textWrap.append(renderMarkdownInline(raw));
    parts.push(textWrap);
    measureEl.replaceChildren(...parts);
    const ok = measureEl.scrollHeight <= cap + MEASURE_SLACK_PX;
    measureEl.replaceChildren();
    measureEl.classList.remove("is-quote-tight");
    measureEl.style.width = "";
    return ok;
  }

  function makePager(): BubblePages {
    return createBubblePages({
      fits,
      scheduler: BROWSER_SCHEDULER,
      onChange(state) {
        if (!silent) onChange(state);
      },
    });
  }

  let pager = makePager();

  function isPaged(state: BubblePageState = pager.state()): boolean {
    return (state.hasMore || state.page > 0) && !state.scroll;
  }

  function clearClasses(): void {
    maxScrollHeight = 0;
    bubbleScroll.style.minHeight = "";
    bubbleEl.classList.remove("is-paged", "is-quote-tight", "is-page-no-quote", "is-page-swap");
  }

  function begin(hovering: boolean): void {
    pager.dispose();
    clearClasses();
    unmeasured = false;
    entries = [];
    events = [];
    endedMode = "none";
    pager = makePager();
    pager.pointer(hovering);
  }

  return {
    begin,
    add(text, sentence) {
      entries.push([text, sentence]);
      pager.add(text, sentence);
    },
    playback(event) {
      events.push(event);
      pager.playback(event);
    },
    typed() {
      pager.typed();
    },
    ended(opts) {
      endedMode = opts?.defer === true ? (endedMode === "final" ? "final" : "defer") : "final";
      pager.ended(opts);
    },
    pointer(over) {
      pager.pointer(over);
    },
    click() {
      return pager.click();
    },
    state: () => pager.state(),
    isPaged: () => isPaged(),
    recordHeight() {
      const h = bubbleScroll.offsetHeight;
      if (h > maxScrollHeight) maxScrollHeight = h;
      const state = pager.state();
      if (maxScrollHeight > 0 && (state.hasMore || state.page > 0)) {
        bubbleScroll.style.minHeight = `${maxScrollHeight}px`;
      }
    },
    syncClasses() {
      const state = pager.state();
      const paged = isPaged(state);
      bubbleEl.classList.toggle("is-paged", paged);
      bubbleEl.classList.toggle("is-quote-tight", state.quoteClamped && !bubbleQuote.hidden);
      bubbleEl.classList.toggle("is-page-no-quote", !state.quote);
      return { paged, moreShown: state.hasMore && state.typed };
    },
    clearClasses,
    remeasure(hovering) {
      if (!unmeasured || !canMeasure()) return false;
      const savedEntries = entries;
      const savedEvents = events;
      const savedEnded = endedMode;
      pager.dispose();
      unmeasured = false;
      entries = [];
      events = [];
      endedMode = "none";
      maxScrollHeight = 0;
      bubbleScroll.style.minHeight = "";
      pager = makePager();
      silent = true;
      try {
        pager.pointer(hovering);
        for (const [text, sentence] of savedEntries) pager.add(text, sentence);
        for (const ev of savedEvents) pager.playback(ev);
        if (savedEnded === "defer") pager.ended({ defer: true });
        else if (savedEnded === "final") pager.ended();
      } finally {
        silent = false;
      }
      return true;
    },
    stop() {
      pager.dispose();
    },
    snapshot() {
      return {
        pager: pager.snapshot(),
        maxScrollHeight,
        unmeasured,
        entries: entries.map(([text, sentence]) => [text, sentence] as const),
        events: events.map((ev) => ({ ...ev })),
        ended: endedMode,
      };
    },
    restore(snapshot, hovering) {
      pager.dispose();
      clearClasses();
      maxScrollHeight = snapshot.maxScrollHeight;
      unmeasured = snapshot.unmeasured;
      entries = snapshot.entries.map(([text, sentence]) => [text, sentence] as const);
      events = snapshot.events.map((ev) => ({ ...ev }));
      endedMode = snapshot.ended;
      pager = makePager();
      silent = true;
      try {
        pager.pointer(hovering);
        pager.restore(snapshot.pager);
      } finally {
        silent = false;
      }
      const state = pager.state();
      if (maxScrollHeight > 0 && (state.hasMore || state.page > 0)) {
        bubbleScroll.style.minHeight = `${maxScrollHeight}px`;
      }
    },
    dispose() {
      pager.dispose();
    },
  };
}
