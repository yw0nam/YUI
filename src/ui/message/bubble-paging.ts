/** Bridges the speech-bubble pager to DOM measurement, cap-change observers, the page renderer and snapshot restore. */

import type { SentencePlayback } from "../../contract";
import { isPlainProse, renderMarkdownInline } from "../markdown/markdown";
import { createBubblePageRenderer } from "./bubble-page-renderer";
import {
  type BubblePageState,
  type BubblePages,
  type BubblePagesFitContext,
  type BubblePagesScheduler,
  type BubblePagesSnapshot,
  createBubblePages,
} from "./bubble-pages";

export interface BubblePagingSnapshot {
  readonly pager: BubblePagesSnapshot;
  readonly speechRaw: string;
  readonly maxScrollHeight: number;
  readonly unmeasured: boolean;
  /** The box layout its pages were cut for, so a restore under another cap re-cuts. */
  readonly layout: { width: number; cap: number; fontSize: number };
}

export interface BubblePagingHost {
  isHidden(): boolean;
  onDraw(state: { paged: boolean; moreShown: boolean }): void;
  onRender(paint: () => void): void;
  onAllTyped(): void;
}

export interface BubblePaging {
  begin(opts: { suppress: boolean; paused: boolean }): void;
  push(text: string, sentence?: number): void;
  playback(event: SentencePlayback): void;
  end(defer: boolean): string;
  finish(): void;
  setPaused(paused: boolean): void;
  activate(): void;
  recut(): void;
  remeasure(): void;
  flush(): void;
  hasText(): boolean;
  isTyping(): boolean;
  isPaged(): boolean;
  isAllTyped(): boolean;
  /** True once the whole reply holds a fenced code block or a table. */
  isScrollMode(): boolean;
  stop(): void;
  clear(): void;
  snapshot(): BubblePagingSnapshot;
  restore(snapshot: BubblePagingSnapshot, opts: { streaming: boolean; paused: boolean }): string;
  dispose(): void;
}

interface BubblePagingOptions {
  bubbleEl: HTMLElement;
  bubbleScroll: HTMLElement;
  bubbleQuote: HTMLElement;
  bubbleText: HTMLElement;
  measureEl: HTMLElement;
  host: BubblePagingHost;
}

interface MeasureBatch {
  cap: number;
  quoteClone: HTMLElement | null;
  thinkClone: Node | null;
  prefixKind: "none" | "first" | "other";
  lastKey: string;
  lastResult: boolean;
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

function readPx(raw: string): number {
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function readLayout(el: HTMLElement): { width: number; cap: number; fontSize: number } {
  const style = getComputedStyle(el);
  return {
    width: el.offsetWidth,
    cap: readPx(style.maxHeight),
    fontSize: readPx(style.fontSize),
  };
}

function isReducedMotion(): boolean {
  return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function createBubblePaging({
  bubbleEl,
  bubbleScroll,
  bubbleQuote,
  bubbleText,
  measureEl,
  host,
}: BubblePagingOptions): BubblePaging {
  let speechRaw = "";
  let streaming = false;
  let stopped = true;
  let disposed = false;
  let unmeasured = false;
  let silent = false;
  let maxScrollHeight = 0;
  let appliedMeasureWidth = 0;
  let lastLayout = { width: 0, cap: 0, fontSize: 0 };
  let batch: MeasureBatch | null = null;
  let recutFrame: number | null = null;
  let cursor = { page: 0, raw: "", closed: false, allTypedNotified: false };
  let lastDraw = { paged: false, moreShown: false };

  // Reusable nodes for measuring plain prose without re-running marked + DOMPurify on each probe.
  const measureTextWrap = document.createElement("span");
  measureTextWrap.className = "yui-bubble__text";
  const measurePlainSpan = document.createElement("span");
  const measurePlainP = document.createElement("p");
  measurePlainSpan.append(measurePlainP);

  function recordHeight(): void {
    if (host.isHidden()) return;
    const h = bubbleScroll.offsetHeight;
    if (h > maxScrollHeight) maxScrollHeight = h;
    const state = pager.state();
    if (maxScrollHeight > 0 && (state.hasMore || state.page > 0)) {
      bubbleScroll.style.minHeight = `${maxScrollHeight}px`;
    }
  }

  const renderer = createBubblePageRenderer({
    bubbleEl,
    bubbleScroll,
    bubbleText,
    isHidden: host.isHidden,
    onRender(paint) {
      host.onRender(() => {
        paint();
        recordHeight();
      });
    },
    onTyped() {
      if (speechRaw === "") {
        if (!cursor.allTypedNotified) {
          cursor.allTypedNotified = true;
          host.onAllTyped();
        }
        return;
      }
      pager.typed();
    },
  });

  function withMeasureBatch<T>(fn: () => T): T {
    if (batch !== null) return fn();
    if (!bubbleEl.hidden) {
      const layout = readLayout(bubbleScroll);
      if (layout.width > 0 && layout.cap > 0) {
        lastLayout = layout;
        if (layout.width !== appliedMeasureWidth) {
          measureEl.style.width = `${layout.width}px`;
          appliedMeasureWidth = layout.width;
        }
        batch = {
          cap: layout.cap,
          quoteClone: null,
          thinkClone: null,
          prefixKind: "none",
          lastKey: "",
          lastResult: true,
        };
      }
    }
    try {
      return fn();
    } finally {
      measureEl.replaceChildren();
      measureEl.classList.remove("is-quote-tight");
      batch = null;
    }
  }

  function fits(raw: string, { first, clamped }: BubblePagesFitContext): boolean {
    if (batch === null) {
      unmeasured = true;
      return true;
    }
    const key = `${first ? (clamped && !bubbleQuote.hidden ? "1c" : "1") : "0"}:${raw}`;
    if (key === batch.lastKey) return batch.lastResult;
    const wantPrefix = first ? "first" : "other";
    if (batch.prefixKind !== wantPrefix) {
      if (first) {
        const parts: Node[] = [];
        if (!bubbleQuote.hidden) {
          if (batch.quoteClone === null) {
            const clone = bubbleQuote.cloneNode(true) as HTMLElement;
            clone.hidden = false;
            batch.quoteClone = clone;
          }
          parts.push(batch.quoteClone);
        }
        if (batch.thinkClone === null) {
          const think = bubbleScroll.querySelector<HTMLElement>(".yui-bubble__think");
          if (think && !think.hidden) batch.thinkClone = think.cloneNode(true);
        }
        if (batch.thinkClone !== null) parts.push(batch.thinkClone);
        parts.push(measureTextWrap);
        measureEl.replaceChildren(...parts);
      } else {
        measureEl.replaceChildren(measureTextWrap);
      }
      batch.prefixKind = wantPrefix;
    }
    measureEl.classList.toggle("is-quote-tight", first && clamped);
    if (isPlainProse(raw)) {
      measurePlainP.textContent = raw;
      if (
        measureTextWrap.firstChild !== measurePlainSpan ||
        measureTextWrap.childNodes.length !== 1
      ) {
        measureTextWrap.replaceChildren(measurePlainSpan);
      }
    } else {
      measureTextWrap.replaceChildren(renderMarkdownInline(raw));
    }
    const ok = measureEl.scrollHeight <= batch.cap + MEASURE_SLACK_PX;
    batch.lastKey = key;
    batch.lastResult = ok;
    return ok;
  }

  function makePager(): BubblePages {
    return createBubblePages({
      fits,
      scheduler: BROWSER_SCHEDULER,
      onChange(state) {
        if (!silent) syncPage(state, true, false);
      },
    });
  }

  let pager = makePager();

  function isPaged(state: BubblePageState = pager.state()): boolean {
    return (state.hasMore || state.page > 0) && !state.scroll;
  }

  function emitDraw(paged: boolean, moreShown: boolean): void {
    if (paged === lastDraw.paged && moreShown === lastDraw.moreShown) return;
    lastDraw = { paged, moreShown };
    host.onDraw(lastDraw);
  }

  function syncClasses(state: BubblePageState): void {
    const paged = isPaged(state);
    bubbleEl.classList.toggle("is-paged", paged);
    bubbleEl.classList.toggle("is-quote-tight", state.quoteClamped && !bubbleQuote.hidden);
    bubbleEl.classList.toggle("is-page-no-quote", !state.quote);
    emitDraw(paged, state.hasMore && state.typed);
  }

  function syncPage(state: BubblePageState, animateSwap: boolean, forceRender: boolean): void {
    const closed = state.hasMore || !streaming;
    if (state.page !== cursor.page) {
      recordHeight();
      cursor = {
        page: state.page,
        raw: state.raw,
        closed,
        allTypedNotified: cursor.allTypedNotified,
      };
      syncClasses(state);
      renderer.swap(state.raw, {
        closed,
        whole: state.typed || host.isHidden() || isReducedMotion(),
        animate: animateSwap && state.page > 0 && !host.isHidden(),
      });
    } else {
      syncClasses(state);
      const rawChanged = state.raw !== cursor.raw;
      const closingNow = closed && !cursor.closed;
      if (rawChanged || closingNow || forceRender) {
        cursor.raw = state.raw;
        if (closingNow) cursor.closed = true;
        renderer.update(state.raw, {
          closed,
          whole: state.typed,
          immediate: closed || forceRender || (rawChanged && state.typed),
        });
      }
    }
    if (state.allTyped && !cursor.allTypedNotified) {
      cursor.allTypedNotified = true;
      host.onAllTyped();
    }
  }

  function announcement(): string {
    if (speechRaw === "") return "";
    return speechRaw === cursor.raw
      ? renderer.announcement()
      : (renderMarkdownInline(speechRaw).textContent ?? "");
  }

  function clear(): void {
    speechRaw = "";
    cursor = { page: 0, raw: "", closed: false, allTypedNotified: false };
    maxScrollHeight = 0;
    bubbleScroll.style.minHeight = "";
    bubbleEl.classList.remove("is-paged", "is-quote-tight", "is-page-no-quote");
    emitDraw(false, false);
    renderer.clear();
  }

  function cancelRecutFrame(): void {
    if (recutFrame !== null) cancelAnimationFrame(recutFrame);
    recutFrame = null;
  }

  function stop(): void {
    stopped = true;
    cancelRecutFrame();
    renderer.stop();
    pager.dispose();
  }

  function recutNow(force: boolean): void {
    if (disposed || stopped || speechRaw === "" || host.isHidden() || bubbleEl.hidden) return;
    const layout = readLayout(bubbleScroll);
    if (!(layout.width > 0) || !(layout.cap > 0)) return;
    if (
      !force &&
      !unmeasured &&
      layout.width === lastLayout.width &&
      layout.cap === lastLayout.cap &&
      layout.fontSize === lastLayout.fontSize
    ) {
      return;
    }
    const wasUnmeasured = unmeasured;
    unmeasured = false;
    maxScrollHeight = 0;
    bubbleScroll.style.minHeight = "";
    silent = true;
    try {
      withMeasureBatch(() => pager.recut());
    } finally {
      silent = false;
    }
    if (wasUnmeasured) {
      cursor = { page: -1, raw: "", closed: false, allTypedNotified: false };
    }
    syncPage(pager.state(), false, true);
  }

  function scheduleRecut(): void {
    if (
      disposed ||
      stopped ||
      recutFrame !== null ||
      speechRaw === "" ||
      host.isHidden() ||
      bubbleEl.hidden
    ) {
      return;
    }
    recutFrame = requestAnimationFrame(() => {
      recutFrame = null;
      recutNow(false);
    });
  }

  const resizeObserver =
    typeof ResizeObserver === "function" ? new ResizeObserver(scheduleRecut) : null;
  resizeObserver?.observe(bubbleScroll);
  const styleObserver =
    typeof MutationObserver === "function" ? new MutationObserver(scheduleRecut) : null;
  styleObserver?.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["style"],
  });
  window.addEventListener("resize", scheduleRecut);

  return {
    begin({ suppress, paused }) {
      pager.dispose();
      cancelRecutFrame();
      clear();
      stopped = false;
      streaming = true;
      unmeasured = false;
      pager = makePager();
      pager.pointer(paused);
      renderer.begin(suppress || isReducedMotion());
    },
    push(text, sentence) {
      if (text === "") return;
      speechRaw += text;
      withMeasureBatch(() => pager.add(text, sentence));
    },
    playback(event) {
      pager.playback(event);
    },
    end(defer) {
      streaming = false;
      pager.ended({ defer });
      if (speechRaw === "") {
        renderer.update("", { closed: true, whole: false, immediate: true });
      } else {
        syncPage(pager.state(), false, false);
      }
      return announcement();
    },
    finish() {
      pager.ended();
    },
    setPaused(paused) {
      pager.pointer(paused);
    },
    activate() {
      if (speechRaw === "") return;
      if (renderer.isTyping()) {
        renderer.flushNow();
        return;
      }
      pager.click();
    },
    recut() {
      cancelRecutFrame();
      recutNow(false);
    },
    remeasure() {
      if (!unmeasured) return;
      cancelRecutFrame();
      recutNow(true);
    },
    flush: renderer.flush,
    hasText: () => speechRaw !== "",
    isTyping: renderer.isTyping,
    isPaged: () => isPaged(),
    isAllTyped: () => speechRaw === "" || pager.state().allTyped,
    isScrollMode: () => pager.isScrollMode(),
    stop,
    clear,
    snapshot() {
      return {
        pager: pager.snapshot(),
        speechRaw,
        maxScrollHeight,
        unmeasured,
        layout: lastLayout,
      };
    },
    restore(snapshot, { streaming: nextStreaming, paused }) {
      pager.dispose();
      cancelRecutFrame();
      clear();
      stopped = false;
      speechRaw = snapshot.speechRaw;
      streaming = nextStreaming;
      maxScrollHeight = snapshot.maxScrollHeight;
      unmeasured = snapshot.unmeasured;
      lastLayout = snapshot.layout;
      pager = makePager();
      silent = true;
      try {
        pager.pointer(paused);
        pager.restore(snapshot.pager);
      } finally {
        silent = false;
      }
      const state = pager.state();
      const closed = state.hasMore || !streaming;
      cursor = { page: state.page, raw: state.raw, closed, allTypedNotified: state.allTyped };
      if (maxScrollHeight > 0 && (state.hasMore || state.page > 0)) {
        bubbleScroll.style.minHeight = `${maxScrollHeight}px`;
      }
      syncClasses(state);
      renderer.swap(state.raw, { closed, whole: true, animate: false });
      if (!closed && state.raw !== "") pager.typed();
      renderer.renderNow();
      return announcement();
    },
    dispose() {
      disposed = true;
      stop();
      resizeObserver?.disconnect();
      styleObserver?.disconnect();
      window.removeEventListener("resize", scheduleRecut);
    },
  };
}
