/** Renders the speech bubble's active page: streaming Markdown, typewriter pacing, parse/render timers and page swaps. */

import { stableMarkdown } from "./stable-markdown";
import { createStreamingMarkdown } from "./streaming-markdown";
import { createTypewriter, TYPE_MS_PER_CHAR } from "./typewriter";

export interface BubblePageRenderer {
  begin(whole: boolean): void;
  swap(raw: string, opts: { closed: boolean; whole: boolean; animate: boolean }): void;
  update(raw: string, opts: { closed: boolean; whole: boolean; immediate: boolean }): void;
  flush(): void;
  flushNow(): void;
  renderNow(): void;
  stop(): void;
  clear(): void;
  isTyping(): boolean;
  announcement(): string;
}

interface BubblePageRendererOptions {
  bubbleEl: HTMLElement;
  bubbleScroll: HTMLElement;
  bubbleText: HTMLElement;
  isHidden(): boolean;
  onRender(paint: () => void): void;
  onTyped(): void;
}

// Rendering keeps pace with the typing.
const SPEECH_RENDER_INTERVAL_MS = TYPE_MS_PER_CHAR;

export function createBubblePageRenderer({
  bubbleEl,
  bubbleScroll,
  bubbleText,
  isHidden,
  onRender,
  onTyped,
}: BubblePageRendererOptions): BubblePageRenderer {
  let markdown = createStreamingMarkdown();
  let currentRaw = "";
  let typing = false;
  let revealed = 0;
  let lastParseAt = Number.NEGATIVE_INFINITY;
  let parseTimer: ReturnType<typeof setTimeout> | null = null;
  let lastRenderAt = Number.NEGATIVE_INFINITY;
  let renderTimer: ReturnType<typeof setTimeout> | null = null;

  function clearRenderTimer(): void {
    if (renderTimer !== null) clearTimeout(renderTimer);
    renderTimer = null;
  }

  function clearParseTimer(): void {
    if (parseTimer !== null) clearTimeout(parseTimer);
    parseTimer = null;
  }

  function renderSpeech(): void {
    clearRenderTimer();
    lastRenderAt = performance.now();
    onRender(() => {
      markdown.render(bubbleText, revealed);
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
    const source = final ? currentRaw : stableMarkdown(currentRaw);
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
    onTyped();
  });

  function resetTyping(whole: boolean): void {
    markdown = createStreamingMarkdown();
    revealed = 0;
    lastRenderAt = Number.NEGATIVE_INFINITY;
    lastParseAt = Number.NEGATIVE_INFINITY;
    clearRenderTimer();
    clearParseTimer();
    typing = !whole;
    typer.begin();
    if (whole) typer.flush();
    bubbleEl.classList.toggle("is-typing", !whole && !isHidden());
  }

  return {
    begin(whole) {
      currentRaw = "";
      resetTyping(whole);
      typing = true;
    },
    swap(raw, { closed, whole, animate }) {
      currentRaw = raw;
      bubbleScroll.scrollTop = 0;
      resetTyping(whole);
      if (animate) {
        bubbleEl.classList.add("is-page-swap");
        void bubbleText.offsetWidth;
        bubbleEl.classList.remove("is-page-swap");
      }
      parse(closed);
      if (closed) typer.end();
    },
    update(raw, { closed, whole, immediate }) {
      currentRaw = raw;
      if (whole) typer.flush();
      if (immediate) parse(closed);
      else parseThrottled();
      if (closed) typer.end();
    },
    flush() {
      typer.flush();
    },
    flushNow() {
      typer.flush();
      // A click answers at once, inside the render interval too.
      if (typing) renderSpeech();
    },
    renderNow: renderSpeech,
    stop() {
      typing = false;
      typer.stop();
      clearRenderTimer();
      clearParseTimer();
      lastRenderAt = Number.NEGATIVE_INFINITY;
      bubbleEl.classList.remove("is-typing");
    },
    clear() {
      currentRaw = "";
      markdown = createStreamingMarkdown();
      bubbleEl.classList.remove("is-page-swap");
      bubbleText.replaceChildren();
    },
    isTyping: () => typing,
    announcement: () => markdown.announcement(),
  };
}
