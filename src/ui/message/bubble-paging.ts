/** Owns paged speech rendering for the bubble: DOM measurement, cap-change re-cutting, streaming Markdown and typewriter. */

import type { SentencePlayback } from "../../contract";
import { renderMarkdownInline } from "../markdown/markdown";
import {
  type BubblePageState,
  type BubblePages,
  type BubblePagesFitContext,
  type BubblePagesScheduler,
  type BubblePagesSnapshot,
  createBubblePages,
} from "./bubble-pages";
import { stableMarkdown } from "./stable-markdown";
import { createStreamingMarkdown } from "./streaming-markdown";
import { createTypewriter, TYPE_MS_PER_CHAR } from "./typewriter";

export interface BubblePagingSnapshot {
  readonly pager: BubblePagesSnapshot;
  readonly speechRaw: string;
  readonly maxScrollHeight: number;
  readonly unmeasured: boolean;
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

// Rendering keeps pace with the typing.
const SPEECH_RENDER_INTERVAL_MS = TYPE_MS_PER_CHAR;
// Subpixel rounding slack so a three-line floor at 140% text fits its computed max-height.
const MEASURE_SLACK_PX = 0.5;
// Any text matching Markdown syntax or autolink tokens takes the full Markdown renderer in fits().
const MARKDOWN_HINT = /[*_`[\]<>~\\#\n|]|^\s*(?:[-+]|[0-9]+[.)])\s|https?:\/\/|www\.|@/i;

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
  let typing = false;
  let renderedPage = 0;
  let renderedRaw = "";
  let renderedClosed = false;
  let allTypedNotified = false;
  let lastPaged = false;
  let lastMoreShown = false;
  let maxScrollHeight = 0;
  let unmeasured = false;
  let silent = false;
  let disposed = false;
  let appliedMeasureWidth = 0;
  let lastLayout = { width: 0, cap: 0, fontSize: 0 };
  let batch: MeasureBatch | null = null;
  let recutFrame: number | null = null;

  let markdown = createStreamingMarkdown();
  let lastParseAt = Number.NEGATIVE_INFINITY;
  let parseTimer: ReturnType<typeof setTimeout> | null = null;
  let revealed = 0;
  let lastRenderAt = Number.NEGATIVE_INFINITY;
  let renderTimer: ReturnType<typeof setTimeout> | null = null;

  // Reusable nodes for measuring plain prose without re-running marked + DOMPurify on each probe.
  const measureTextWrap = document.createElement("span");
  measureTextWrap.className = "yui-bubble__text";
  const measurePlainSpan = document.createElement("span");
  const measurePlainP = document.createElement("p");
  measurePlainSpan.append(measurePlainP);

  function clearRenderTimer(): void {
    if (renderTimer !== null) clearTimeout(renderTimer);
    renderTimer = null;
  }

  function clearParseTimer(): void {
    if (parseTimer !== null) clearTimeout(parseTimer);
    parseTimer = null;
  }

  function recordHeight(): void {
    if (host.isHidden()) return;
    const h = bubbleScroll.offsetHeight;
    if (h > maxScrollHeight) maxScrollHeight = h;
    const state = pager.state();
    if (maxScrollHeight > 0 && (state.hasMore || state.page > 0)) {
      bubbleScroll.style.minHeight = `${maxScrollHeight}px`;
    }
  }

  function renderSpeech(): void {
    clearRenderTimer();
    lastRenderAt = performance.now();
    host.onRender(() => {
      markdown.render(bubbleText, revealed);
      recordHeight();
    });
  }

  function renderThrottled(): void {
    const wait = lastRenderAt + SPEECH_RENDER_INTERVAL_MS - performance.now();
    if (wait <= 0) renderSpeech();
    else renderTimer ??= setTimeout(renderSpeech, wait);
  }

  function parse(final = false): void {
    clearParseTimer();
    lastParseAt = performance.now();
    const source = final ? renderedRaw : stableMarkdown(renderedRaw);
    const before = revealed;
    typer.received(markdown.update(source, !final));
    // A rendering that revealed nothing new (an image has no text) still draws.
    if (revealed === before) renderThrottled();
  }

  function parseThrottled(): void {
    const wait = lastParseAt + SPEECH_RENDER_INTERVAL_MS - performance.now();
    if (wait <= 0) parse();
    else parseTimer ??= setTimeout(parse, wait);
  }

  const typer = createTypewriter((count, { done }) => {
    if (!done) {
      if (count !== revealed) {
        revealed = count;
        renderThrottled();
      }
      return;
    }
    typing = false;
    revealed = count;
    renderSpeech();
    bubbleEl.classList.remove("is-typing");
    if (speechRaw === "") {
      if (!allTypedNotified) {
        allTypedNotified = true;
        host.onAllTyped();
      }
      return;
    }
    pager.typed();
  });

  function resetPageTyping(whole: boolean): void {
    markdown = createStreamingMarkdown();
    revealed = 0;
    lastRenderAt = Number.NEGATIVE_INFINITY;
    lastParseAt = Number.NEGATIVE_INFINITY;
    clearRenderTimer();
    clearParseTimer();
    typing = !whole;
    typer.begin();
    if (whole) typer.flush();
    bubbleEl.classList.toggle("is-typing", !whole && !host.isHidden());
  }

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
    if (!MARKDOWN_HINT.test(raw)) {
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
    if (paged === lastPaged && moreShown === lastMoreShown) return;
    lastPaged = paged;
    lastMoreShown = moreShown;
    host.onDraw({ paged, moreShown });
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
    if (state.page !== renderedPage) {
      recordHeight();
      renderedPage = state.page;
      renderedRaw = state.raw;
      renderedClosed = closed;
      bubbleScroll.scrollTop = 0;
      syncClasses(state);
      resetPageTyping(state.typed || host.isHidden() || isReducedMotion());
      if (animateSwap && state.page > 0 && !host.isHidden()) {
        bubbleEl.classList.add("is-page-swap");
        void bubbleText.offsetWidth;
        bubbleEl.classList.remove("is-page-swap");
      }
      parse(closed);
      if (closed) typer.end();
    } else {
      syncClasses(state);
      const rawChanged = state.raw !== renderedRaw;
      const closingNow = closed && !renderedClosed;
      if (rawChanged || closingNow || forceRender) {
        renderedRaw = state.raw;
        if (closingNow) renderedClosed = true;
        if (state.typed) typer.flush();
        if (closed || forceRender || (rawChanged && state.typed)) parse(closed);
        else parseThrottled();
        if (closed) typer.end();
      }
    }
    if (state.allTyped && !allTypedNotified) {
      allTypedNotified = true;
      host.onAllTyped();
    }
  }

  function announcement(): string {
    if (speechRaw === "") return "";
    return speechRaw === renderedRaw
      ? markdown.announcement()
      : (renderMarkdownInline(speechRaw).textContent ?? "");
  }

  function clearClasses(): void {
    maxScrollHeight = 0;
    bubbleScroll.style.minHeight = "";
    bubbleEl.classList.remove("is-paged", "is-quote-tight", "is-page-no-quote", "is-page-swap");
  }

  function clear(): void {
    speechRaw = "";
    renderedPage = 0;
    renderedRaw = "";
    renderedClosed = false;
    allTypedNotified = false;
    clearClasses();
    emitDraw(false, false);
    markdown = createStreamingMarkdown();
    bubbleText.replaceChildren();
  }

  function stop(): void {
    cancelRecutFrame();
    typing = false;
    typer.stop();
    clearRenderTimer();
    clearParseTimer();
    lastRenderAt = Number.NEGATIVE_INFINITY;
    bubbleEl.classList.remove("is-typing");
    pager.dispose();
  }

  function recutNow(force: boolean): void {
    if (disposed || speechRaw === "" || host.isHidden() || bubbleEl.hidden) return;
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
      renderedPage = -1;
      renderedRaw = "";
      renderedClosed = false;
      allTypedNotified = false;
    }
    syncPage(pager.state(), false, true);
  }

  function scheduleRecut(): void {
    if (disposed || recutFrame !== null || speechRaw === "" || host.isHidden() || bubbleEl.hidden) {
      return;
    }
    recutFrame = requestAnimationFrame(() => {
      recutFrame = null;
      recutNow(false);
    });
  }

  function cancelRecutFrame(): void {
    if (recutFrame !== null) cancelAnimationFrame(recutFrame);
    recutFrame = null;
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
      streaming = true;
      unmeasured = false;
      pager = makePager();
      pager.pointer(paused);
      resetPageTyping(suppress || isReducedMotion());
      typing = true;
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
        parse(true);
        typer.end();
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
      if (typing) {
        typer.flush();
        // A click answers at once, inside the render interval too.
        if (typing) renderSpeech();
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
    flush() {
      typer.flush();
    },
    hasText: () => speechRaw !== "",
    isTyping: () => typing,
    isPaged: () => isPaged(),
    isAllTyped: () => speechRaw === "" || pager.state().allTyped,
    stop,
    clear,
    snapshot() {
      return {
        pager: pager.snapshot(),
        speechRaw,
        maxScrollHeight,
        unmeasured,
      };
    },
    restore(snapshot, { streaming: nextStreaming, paused }) {
      pager.dispose();
      cancelRecutFrame();
      clear();
      speechRaw = snapshot.speechRaw;
      streaming = nextStreaming;
      maxScrollHeight = snapshot.maxScrollHeight;
      unmeasured = snapshot.unmeasured;
      pager = makePager();
      silent = true;
      try {
        pager.pointer(paused);
        pager.restore(snapshot.pager);
      } finally {
        silent = false;
      }
      const state = pager.state();
      renderedPage = state.page;
      renderedRaw = state.raw;
      renderedClosed = state.hasMore || !streaming;
      allTypedNotified = state.allTyped;
      if (maxScrollHeight > 0 && (state.hasMore || state.page > 0)) {
        bubbleScroll.style.minHeight = `${maxScrollHeight}px`;
      }
      syncClasses(state);
      resetPageTyping(true);
      parse(renderedClosed);
      if (renderedClosed) typer.end();
      else if (renderedRaw !== "") pager.typed();
      renderSpeech();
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
