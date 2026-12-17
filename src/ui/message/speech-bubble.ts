/**
 * Speech bubble — dwell/scroll/markdown/aria for streamed backend speech.
 *
 * Pure renderer — firing ≠ judgment: this only *draws* the text handed to it.
 * Judgment (whether/what to speak) is the backend's.
 */

import { createElement } from "react";
import type { PlaybackOutcome, UtteranceIdentity } from "../../contract";
import type { SentencePlayback } from "../../contract/types";
import type { SpeechAction } from "../../io/bridge/message/message-remote";
import type { BubbleDisplay } from "../../settings/appearance/bubble-display-settings";
import { afterFadeOut } from "../fade-out/fade-out";
import { getLocale, subscribe as subscribeLocale } from "../i18n";
import { renderMarkdownInline } from "../markdown/markdown";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import type { BubblePageState } from "./bubble-pages";
import { type BubblePagingSnapshot, createBubblePaging } from "./bubble-paging";
import { clearBubbleClasses, createBubbleRecede } from "./bubble-recede";
import { type SpeechBubbleDraw, SpeechBubbleView } from "./speech-bubble-view";
import { stableMarkdown } from "./stable-markdown";
import { createStreamingMarkdown } from "./streaming-markdown";
import { createTypewriter, TYPE_MS_PER_CHAR } from "./typewriter";
import { createVoiceOnlyVisibility } from "./voice-only";

export interface SpeechBubble {
  /** Reveal the bubble (empty) + caret ON. Called before streaming starts. */
  beginSpeech(
    identity?: UtteranceIdentity,
    opts?: { aside?: boolean; parks?: "new" | "keep" },
  ): void;
  /** Shows the line a parking beginSpeech set aside, fully revealed, with its deferred state. No-op with none parked. */
  restoreSpeech(): void;
  /** Append a closed sentence (with its voice index) or a full text chunk. */
  pushSpeech(text: string, identity?: UtteranceIdentity, sentence?: number): void;
  /** Report a sentence's playback event so paged speech turns in step with the voice. */
  speechPlayback(event: SentencePlayback): void;
  /**
   * Caret OFF. By default, auto-fades after dwell (also used when the full text arrives at once).
   * When defer=true, the fade is held — the bubble stays until TTS playback ends and finishSpeech() is called.
   */
  endSpeech(opts?: { defer?: boolean }): void;
  /** Playback ended: a deferred bubble takes its dwell once all of the line shows. */
  finishSpeech(outcome?: PlaybackOutcome): void;
  /** Hide the bubble immediately (ignoring dwell). */
  hideSpeech(): void;
  /** Offers in-place buttons under the current speech; an empty list drops the ones shown. */
  showSpeechActions(actions: readonly SpeechAction[]): void;
  /** Show the bubble for content other than speech, holding off any pending fade; speech is left as it is unless `clearSpeech` drops it. */
  reveal(opts?: { clearSpeech?: boolean }): void;
  /**
   * Content other than speech settled. Speech still streaming or awaiting playback keeps its own exit;
   * otherwise a bubble with nothing to show hides, and one with content takes the dwell (or the hold).
   */
  release(hasContent: boolean): void;
  /** Re-measure the box after content other than speech changed its height. */
  measure(): void;
  /** While on, no dwell is armed: a turn the user started is still running. Turning it off arms nothing by itself; the caller releases. */
  holdForTurn(on: boolean): void;
  /** While on (the backlog shows), no dwell is armed; turning it off settles the bubble into its dwell. A hide turns it off. */
  keepOpen(on: boolean): void;
  /** Calls back true when a line begins or other content shows, false on every hide; returns the unsubscribe. */
  onShown(listener: (shown: boolean) => void): () => void;
  /** Lift the bubble above the input by totalOffsetPx (input bottom + input height + gap). */
  liftAboveInput(totalOffsetPx: number): void;
  /** Restore the bubble's default (input-closed) position. */
  resetPosition(): void;
  dispose(): void;
}

interface SpeechBubbleElements {
  /** overlay root (.yui-ui) — read for the --yui-dwell CSS token. */
  root: HTMLElement;
  /** Positioning wrapper — carries the state classes and the fade; the bubble's React root mounts into it. */
  bubbleEl: HTMLElement;
  /** Screen-reader-only announce region — the visual bubble is not live; once speech settles, announce once here. */
  bubbleSr: HTMLElement;
}

/** The bubble's inner elements the other writers fill or wire; read-only. */
export interface SpeechBubbleParts {
  /** The box's frame; the backlog and the plate mount into it, so its React child list stays static. */
  readonly frame: HTMLElement;
  /** The quoted lines' slot, the scroller's first child; hidden unless a writer fills it. */
  readonly quote: HTMLElement;
  /** The streamed text, after the quote. */
  readonly text: HTMLElement;
  /** Moves speech into the message window; the window's wiring shows it and answers its click. */
  readonly pop: HTMLButtonElement;
  /** Wires the Backlog check after createBacklog mounts on this bubble's frame. */
  setHasBacklog(fn: () => boolean): void;
}

const DEFAULT_DWELL = 5000;
const DEFAULT_RECEDE = 700;
const RECEDE_FALLBACK_MARGIN_MS = 200;
// Unvoiced reading pace: holds max(dwell, rendered chars / 15 s) after typing ends.
const READ_CHARS_PER_SEC = 15;
// Rendering keeps pace with the typing.
const SPEECH_RENDER_INTERVAL_MS = TYPE_MS_PER_CHAR;
// If the user is within this many px of the bottom, treat as pinned for auto-scroll.
const SCROLL_PIN_SLACK_PX = 8;

interface SpeechBubbleOptions {
  /** dwell (config value) override. Default = --yui-dwell token. */
  dwellMs?: number;
  /** Bubble display mode ("recede" | "keep" | "voice_only"). Default = "recede". */
  display?: () => BubbleDisplay;
  /** Subscribes to display mode changes so a change applies at once to the bubble on screen. */
  subscribeDisplay?: (cb: () => void) => () => void;
  /** Whether a working voice is available for Voice only; false reveals the bubble. */
  voiceAvailable?: () => boolean;
  /** Called each time a line's typing reports all of it shown, a click-to-complete included. */
  onAllShown?: () => void;
  /** Character-window bubble variant: recedes after dwell, uses reading-time dwell when unvoiced, and keeps the Backlog pill after recede. */
  compact?: boolean;
}

export function createSpeechBubble(
  { root, bubbleEl, bubbleSr }: SpeechBubbleElements,
  {
    dwellMs,
    display,
    subscribeDisplay,
    voiceAvailable,
    onAllShown,
    compact = false,
  }: SpeechBubbleOptions = {},
): SpeechBubble & SpeechBubbleParts {
  const dwell = dwellMs ?? readDurationToken(root, "--yui-dwell") ?? DEFAULT_DWELL;
  const recedeFallbackMs =
    (readDurationToken(root, "--yui-dur-recede") ?? DEFAULT_RECEDE) + RECEDE_FALLBACK_MARGIN_MS;
  const readDisplay = (): BubbleDisplay => {
    const mode = display?.() ?? "recede";
    return !compact && mode === "voice_only" ? "recede" : mode;
  };
  const holdOpen = (): boolean => readDisplay() === "keep";
  const isVoiceAvailable = (): boolean => voiceAvailable?.() ?? false;
  const voiceOnly = createVoiceOnlyVisibility();
  let dwellTimer: ReturnType<typeof setTimeout> | null = null;
  // Separate line lifecycle from visibility so Voice only keeps quote/text/sr state while hidden.
  let speechActive = false;
  let streaming = false;
  let typing = false;
  // Whether the fade is being held by endSpeech({ defer:true }) — finishSpeech() releases it.
  let deferred = false;
  // Whether at least one clip actually played for this line; voiced lines hold dwell, unvoiced lines hold reading time.
  let voiced = false;
  // The line's markdown as received, and the currently shown page's rendering cursor.
  let speechRaw = "";
  let renderedPage = 0;
  let renderedRaw = "";
  let renderedClosed = false;
  let allTypedNotified = false;
  // The received line's rendering — its stable part while it streams, all of it once it ends.
  let markdown = createStreamingMarkdown();
  let lastParseAt = Number.NEGATIVE_INFINITY;
  let parseTimer: ReturnType<typeof setTimeout> | null = null;
  // How many characters of the rendered text show.
  let revealed = 0;
  let lastRenderAt = Number.NEGATIVE_INFINITY;
  let renderTimer: ReturnType<typeof setTimeout> | null = null;
  // Whether the user is hovering over or focusing inside the bubble.
  let hovering = false;
  let focusInside = false;
  // Whether a dwell debt remains (timer-arming can be held).
  let dwellArmed = false;
  // Whether the user dismissed this utterance — the rest of its stream stays hidden.
  let dismissed = false;
  // Whether revealed content other than speech is still arriving — the previous reply's end arms no dwell meanwhile.
  let revealHeld = false;
  // Whether a turn the user started is still running — the bubble arms no dwell meanwhile.
  let turnHeld = false;
  // Whether the backlog shows — the bubble arms no dwell meanwhile.
  let keptOpen = false;
  const shownListeners = new Set<(shown: boolean) => void>();
  const notifyShown = (shown: boolean): void => {
    for (const listener of shownListeners) listener(shown);
  };
  let cancelFade: (() => void) | null = null;
  let showFrame: number | null = null;
  // Whether speech actions show; cleared with the slot.
  let actionsShown = false;
  // The line a parking beginSpeech set aside for restoreSpeech.
  let parked: {
    raw: string;
    deferred: boolean;
    finished: boolean;
    voiced: boolean;
    voiceHidden: boolean;
    pager: BubblePagingSnapshot;
  } | null = null;

  const recede = compact
    ? createBubbleRecede({ bubbleEl, fallbackMs: recedeFallbackMs, onSettle: finishRecede })
    : null;

  const draw = createDrawStore<SpeechBubbleDraw>({
    locale: getLocale(),
    actions: [],
    actionsKey: 0,
    paged: false,
    moreShown: false,
  });
  const view = mountReactRoot(
    bubbleEl,
    createElement(SpeechBubbleView, {
      store: draw,
      onClose: onCloseClick,
      onBoxClick,
      onBoxKeyDown,
    }),
    { name: "speech-bubble" },
  );
  const frame = bubbleEl.querySelector<HTMLElement>(".yui-bubble__frame")!;
  const bubbleScroll = bubbleEl.querySelector<HTMLElement>(".yui-bubble__scroll")!;
  const measureEl = bubbleEl.querySelector<HTMLElement>(".yui-bubble__measure")!;
  const pop = bubbleEl.querySelector<HTMLButtonElement>(".yui-bubble__pop")!;
  // The scroller is an island: React renders it empty and never updates inside it.
  const bubbleQuote = document.createElement("div");
  bubbleQuote.className = "yui-bubble__quote";
  bubbleQuote.hidden = true;
  const bubbleText = document.createElement("span");
  bubbleText.className = "yui-bubble__text";
  const caret = document.createElement("span");
  caret.className = "yui-bubble__caret";
  caret.setAttribute("aria-hidden", "true");
  caret.textContent = "|";
  bubbleScroll.append(bubbleQuote, bubbleText, caret);

  const paging = createBubblePaging({
    bubbleEl,
    bubbleScroll,
    bubbleQuote,
    measureEl,
    onChange: (state) => syncPage(state, true),
  });

  const isReducedMotion = (): boolean =>
    globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

  function syncDraw(paged: boolean, moreShown: boolean): void {
    const cur = draw.get();
    if (cur.paged !== paged || cur.moreShown !== moreShown) {
      draw.set({ paged, moreShown });
    }
  }

  function announcementFor(raw: string, shownRaw: string): string {
    if (raw === "") return "";
    return raw === shownRaw
      ? markdown.announcement()
      : (renderMarkdownInline(raw).textContent ?? "");
  }

  function syncPage(state: BubblePageState, animateSwap: boolean): void {
    const closed = state.hasMore || !streaming;
    if (state.page !== renderedPage) {
      if (!voiceOnly.isHidden()) paging.recordHeight();
      renderedPage = state.page;
      renderedRaw = state.raw;
      renderedClosed = closed;
      markdown = createStreamingMarkdown();
      revealed = 0;
      lastRenderAt = Number.NEGATIVE_INFINITY;
      lastParseAt = Number.NEGATIVE_INFINITY;
      clearRenderTimer();
      clearParseTimer();
      bubbleScroll.scrollTop = 0;
      typing = true;
      typer.begin();
      if (voiceOnly.isHidden() || isReducedMotion()) typer.flush();
      if (!voiceOnly.isHidden()) bubbleEl.classList.add("is-typing");
      const { paged, moreShown } = paging.syncClasses();
      syncDraw(paged, moreShown);
      if (animateSwap && state.page > 0 && !voiceOnly.isHidden()) {
        bubbleEl.classList.add("is-page-swap");
        void bubbleText.offsetWidth;
        bubbleEl.classList.remove("is-page-swap");
      }
      parse(closed);
      if (closed) typer.end();
    } else {
      const { paged, moreShown } = paging.syncClasses();
      syncDraw(paged, moreShown);
      if (state.raw !== renderedRaw) {
        renderedRaw = state.raw;
        if (closed) {
          renderedClosed = true;
          parse(true);
          typer.end();
        } else {
          parseThrottled();
        }
      } else if (closed && !renderedClosed) {
        renderedClosed = true;
        parse(true);
        typer.end();
      }
    }
    if (state.allTyped && !allTypedNotified) {
      allTypedNotified = true;
      settleIntoDwell();
      onAllShown?.();
    }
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
      settleIntoDwell();
      if (!allTypedNotified) {
        allTypedNotified = true;
        onAllShown?.();
      }
      return;
    }
    paging.typed();
  });

  function clearDwell(): void {
    if (dwellTimer !== null) {
      clearTimeout(dwellTimer);
      dwellTimer = null;
    }
  }

  function lineDwell(): number {
    if (!compact || voiced) return dwell;
    const chars = (bubbleText.textContent ?? "").length;
    return Math.max(dwell, (chars / READ_CHARS_PER_SEC) * 1000);
  }

  // Arm dwell — held while reading an overflowing bubble or after catching a recede mid-fade.
  function armDwell(): void {
    clearDwell();
    if (recede?.isHeld()) return;
    if ((hovering || focusInside) && bubbleEl.classList.contains("is-scrollable")) return;
    dwellTimer = setTimeout(() => {
      dwellArmed = false;
      if (recede) recede.start();
      else hideSpeech();
    }, lineDwell());
  }

  function finishRecede(): void {
    clearDwell();
    dwellArmed = false;
    speechActive = false;
    streaming = false;
    voiceOnly.reset();
    deferred = false;
    turnHeld = false;
    keptOpen = false;
    notifyShown(false);
    stopTyping();
    paging.stop();
    lastRenderAt = Number.NEGATIVE_INFINITY;
    cancelShowFrame();
    clearSpeechActions();
    if (recede?.enterPill()) return;
    clearBubbleClasses(bubbleEl);
    bubbleEl.hidden = true;
    clearLine();
    bubbleQuote.hidden = true;
  }

  const hasRenderedLink = (): boolean => bubbleText.querySelector("a[href]") !== null;
  const lineProgress = () => ({ streaming, deferred, turnHeld, revealHeld });

  // Keeps the wrapper hidden or in the Backlog pill-only state while Voice only suppresses the reply.
  function enterVoiceHiddenSurface(): void {
    cancelShowFrame();
    cancelFade?.();
    cancelFade = null;
    clearDwell();
    dwellArmed = false;
    if (keptOpen || recede?.isHeld()) return;
    if (recede?.enterPill()) return;
    clearBubbleClasses(bubbleEl);
    bubbleEl.hidden = true;
  }

  function revealVoiceHidden(): void {
    cancelFade?.();
    cancelFade = null;
    recede?.reset();
    bubbleEl.hidden = false;
    bubbleEl.classList.toggle("is-streaming", streaming);
    if (paging.remeasure(hovering)) {
      const state = paging.state();
      renderedPage = -1;
      renderedRaw = "";
      renderedClosed = false;
      allTypedNotified = false;
      syncPage(state, false);
    }
    bubbleEl.classList.toggle("is-typing", typing);
    showNextFrame();
    notifyShown(true);
    scrollBubbleToEnd(true);
    settleIntoDwell();
  }

  // Arm the transition on the next frame (won't animate in the same frame right after clearing hidden).
  function showNextFrame(): void {
    if (showFrame !== null) cancelAnimationFrame(showFrame);
    showFrame = requestAnimationFrame(() => {
      showFrame = null;
      bubbleEl.classList.add("is-visible");
    });
  }

  // A hide landing before that frame must not be undone by it.
  function cancelShowFrame(): void {
    if (showFrame !== null) cancelAnimationFrame(showFrame);
    showFrame = null;
  }

  function isPinnedToEnd(): boolean {
    return (
      bubbleScroll.scrollHeight - bubbleScroll.scrollTop - bubbleScroll.clientHeight <=
      SCROLL_PIN_SLACK_PX
    );
  }

  // Scroll a height-capped bubble to the end so the latest line stays visible (keeps position if pin=false).
  // Only toggle is-scrollable on overflow so the top fade applies (short speech doesn't clip its first line).
  function scrollBubbleToEnd(pin = true): void {
    if (pin && !paging.isPaged()) bubbleScroll.scrollTop = bubbleScroll.scrollHeight;
    measure();
  }

  function measure(): void {
    bubbleEl.classList.toggle(
      "is-scrollable",
      !paging.isPaged() && bubbleScroll.scrollHeight > bubbleScroll.clientHeight,
    );
  }

  function clearRenderTimer(): void {
    if (renderTimer !== null) clearTimeout(renderTimer);
    renderTimer = null;
  }

  function clearParseTimer(): void {
    if (parseTimer !== null) clearTimeout(parseTimer);
    parseTimer = null;
  }

  // Hands the typewriter the rendered text; a line still streaming renders only what later text cannot change.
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

  function renderSpeech(): void {
    clearRenderTimer();
    // Measure before updating — don't yank down a user who has scrolled up to read.
    const pin = isPinnedToEnd();
    markdown.render(bubbleText, revealed);
    lastRenderAt = performance.now();
    if (voiceOnly.revealIf(hasRenderedLink())) {
      revealVoiceHidden();
      return;
    }
    if (!voiceOnly.isHidden()) {
      paging.recordHeight();
      scrollBubbleToEnd(pin);
    }
  }

  // The last reveal inside the interval still renders once the interval passes.
  function renderThrottled(): void {
    const wait = lastRenderAt + SPEECH_RENDER_INTERVAL_MS - performance.now();
    if (wait <= 0) renderSpeech();
    else renderTimer ??= setTimeout(renderSpeech, wait);
  }

  // Drops the line's typing: no reveal or caret outlives it.
  function stopTyping(): void {
    typing = false;
    typer.stop();
    clearRenderTimer();
    clearParseTimer();
    bubbleEl.classList.remove("is-typing");
  }

  // Drops the line's text and its rendering.
  function clearLine(): void {
    speechRaw = "";
    renderedPage = 0;
    renderedRaw = "";
    renderedClosed = false;
    allTypedNotified = false;
    paging.clearClasses();
    syncDraw(false, false);
    markdown = createStreamingMarkdown();
    bubbleText.replaceChildren();
  }

  function beginSpeech(
    identity?: UtteranceIdentity,
    opts?: { aside?: boolean; parks?: "new" | "keep" },
  ): void {
    if (opts?.parks === "new") {
      parked =
        speechRaw !== ""
          ? {
              raw: speechRaw,
              deferred,
              finished: !streaming,
              voiced,
              voiceHidden: voiceOnly.isHidden(),
              pager: paging.snapshot(),
            }
          : null;
    } else if (opts?.parks !== "keep") {
      parked = null;
    }
    const alwaysShow =
      identity === undefined || opts?.aside === true || identity.event_name === "greeting";
    const suppress = voiceOnly.beginLine({
      alwaysShow,
      mode: readDisplay(),
      voiceAvailable: isVoiceAvailable(),
    });
    const wasRecededOpen = Boolean(recede?.isReceded() && keptOpen);
    clearDwell();
    // An old hide's fade would drop this line when its transitionend lands; drop it instead.
    cancelFade?.();
    cancelFade = null;
    recede?.reset();
    if (wasRecededOpen) notifyShown(false);
    speechActive = true;
    streaming = true;
    typing = true;
    deferred = false;
    voiced = false;
    dismissed = false;
    revealHeld = false;
    keptOpen = false;
    bubbleEl.classList.remove("is-held");
    clearLine();
    paging.begin(hovering);
    revealed = 0;
    lastRenderAt = Number.NEGATIVE_INFINITY;
    lastParseAt = Number.NEGATIVE_INFINITY;
    clearRenderTimer();
    clearParseTimer();
    bubbleSr.textContent = "";
    clearSpeechActions();
    typer.begin();
    if (suppress || isReducedMotion()) {
      typer.flush();
    }
    if (!turnHeld) bubbleQuote.hidden = true;
    if (suppress) {
      enterVoiceHiddenSurface();
      return;
    }
    bubbleEl.hidden = false;
    bubbleEl.classList.add("is-streaming", "is-typing");
    showNextFrame();
    notifyShown(true);
  }

  function restoreSpeech(): void {
    if (parked === null) return;
    const snapshot = parked;
    parked = null;
    clearDwell();
    dwellArmed = false;
    cancelFade?.();
    cancelFade = null;
    recede?.reset();
    speechActive = true;
    streaming = !snapshot.finished;
    typing = false;
    deferred = snapshot.deferred;
    voiced = snapshot.voiced;
    dismissed = false;
    clearLine();
    speechRaw = snapshot.raw;
    voiceOnly.beginLine({
      alwaysShow: !snapshot.voiceHidden,
      mode: readDisplay(),
      voiceAvailable: isVoiceAvailable(),
    });
    paging.restore(snapshot.pager, hovering);
    const state = paging.state();
    renderedPage = state.page;
    renderedRaw = state.raw;
    renderedClosed = state.hasMore || !streaming;
    allTypedNotified = state.allTyped;
    const { paged, moreShown } = paging.syncClasses();
    syncDraw(paged, moreShown);
    const rendered = markdown.update(renderedRaw, !renderedClosed);
    typer.begin();
    typer.received(rendered);
    typer.flush();
    revealed = rendered.length;
    lastRenderAt = Number.NEGATIVE_INFINITY;
    lastParseAt = Number.NEGATIVE_INFINITY;
    bubbleEl.classList.remove("is-streaming", "is-typing");
    renderSpeech();
    if (renderedClosed) typer.end();
    else if (renderedRaw !== "") paging.typed();
    bubbleSr.textContent = announcementFor(speechRaw, renderedRaw);
    if (voiceOnly.isHidden()) {
      enterVoiceHiddenSurface();
      return;
    }
    bubbleEl.hidden = false;
    bubbleEl.classList.add("is-visible");
    showNextFrame();
    notifyShown(true);
    scrollBubbleToEnd(true);
    if (!deferred) settleIntoDwell();
  }

  function reveal(opts?: { clearSpeech?: boolean }): void {
    clearDwell();
    dwellArmed = false;
    revealHeld = true;
    const wasReceding = recede?.reset() ?? false;
    const clearSpeech = Boolean(cancelFade || wasReceding || opts?.clearSpeech);
    if (clearSpeech) {
      // The fade was about to drop this speech; drop it now so it doesn't return beside the new content.
      cancelFade?.();
      cancelFade = null;
      stopTyping();
      paging.stop();
      clearLine();
      speechActive = false;
      streaming = false;
      voiced = false;
      clearSpeechActions();
      bubbleEl.classList.remove("is-streaming");
    }
    if (!turnHeld) bubbleQuote.hidden = true;
    if (
      voiceOnly.beginReveal({
        clearSpeech,
        mode: readDisplay(),
        voiceAvailable: isVoiceAvailable(),
      })
    ) {
      enterVoiceHiddenSurface();
      return;
    }
    bubbleEl.hidden = false;
    showNextFrame();
    notifyShown(true);
  }

  function release(hasContent: boolean): void {
    revealHeld = false;
    if (turnHeld) return;
    if (voiceOnly.isHidden()) {
      if (!hasContent && speechRaw === "" && !streaming && !deferred) {
        voiceOnly.clearHidden();
        if (!recede?.isReceded()) hideSpeech();
      }
      return;
    }
    if (bubbleEl.hidden || cancelFade || recede?.isReceding() || deferred) return;
    if (streaming) return;
    if (!hasContent && speechRaw === "") {
      hideSpeech();
      return;
    }
    settleIntoDwell();
  }

  function pushSpeech(text: string, identity?: UtteranceIdentity, sentence?: number): void {
    if (dismissed) return;
    if (!speechActive) beginSpeech(identity);
    if (text === "") return;
    speechRaw += text;
    paging.add(text, sentence);
  }

  function speechPlayback(event: SentencePlayback): void {
    if (dismissed || !speechActive) return;
    paging.playback(event);
  }

  function endSpeech(opts?: { defer?: boolean }): void {
    if (dismissed || (!speechActive && recede?.isReceded())) return;
    if (!speechActive && bubbleEl.hidden && speechRaw === "") return;
    streaming = false;
    const pin = isPinnedToEnd();
    if (!voiceOnly.isHidden()) {
      bubbleEl.hidden = false;
      bubbleEl.classList.add("is-visible");
    }
    bubbleEl.classList.remove("is-streaming");
    clearDwell();
    // A deferred line holds the fade until playback ends — finishSpeech() arms the dwell.
    deferred = opts?.defer === true;
    paging.ended({ defer: deferred });
    // The line is whole now: render the shown page whole and announce the full line once.
    if (speechRaw === "") {
      parse(true);
      typer.end();
    } else {
      syncPage(paging.state(), false);
    }
    const announced = announcementFor(speechRaw, renderedRaw);
    if (bubbleSr.textContent !== announced) bubbleSr.textContent = announced;
    if (!voiceOnly.isHidden()) scrollBubbleToEnd(pin);
    if (paging.state().allTyped) settleIntoDwell();
  }

  function finishSpeech(outcome?: PlaybackOutcome): void {
    if (!deferred) return;
    deferred = false;
    voiced = outcome?.played === true;
    paging.ended();
    const decision = voiceOnly.onFinish(outcome);
    if (decision === "reveal") {
      revealVoiceHidden();
      return;
    }
    if (decision === "keep-hidden") {
      if (bubbleEl.classList.contains("is-visible")) {
        voiceOnly.clearHidden();
        settleIntoDwell();
        return;
      }
      enterVoiceHiddenSurface();
      return;
    }
    if (bubbleEl.hidden) return;
    settleIntoDwell();
  }

  // Held speech never fades — mark it so the close button (its only exit) stays visible.
  // Shown speech actions hold the bubble the same way.
  function hold(): boolean {
    const on = holdOpen() || actionsShown;
    bubbleEl.classList.toggle("is-held", on);
    return on;
  }

  // A settled, visible bubble takes its dwell — unless something holds it open or speech is still in flight.
  function settleIntoDwell(): void {
    if (
      voiceOnly.isHidden() ||
      hold() ||
      deferred ||
      revealHeld ||
      turnHeld ||
      keptOpen ||
      streaming ||
      typing ||
      (speechRaw !== "" && !paging.state().allTyped)
    ) {
      return;
    }
    dwellArmed = true;
    armDwell();
  }

  function hideSpeech(): void {
    clearDwell();
    dwellArmed = false;
    parked = null;
    speechActive = false;
    streaming = false;
    voiceOnly.reset();
    deferred = false;
    turnHeld = false;
    keptOpen = false;
    recede?.reset();
    notifyShown(false);
    stopTyping();
    paging.stop();
    lastRenderAt = Number.NEGATIVE_INFINITY;
    cancelShowFrame();
    clearBubbleClasses(bubbleEl);
    if (compact) bubbleEl.classList.add("is-dismissing");
    clearSpeechActions();
    cancelFade?.();
    cancelFade = afterFadeOut(
      bubbleEl,
      () => {
        cancelFade = null;
        if (!bubbleEl.classList.contains("is-visible")) {
          bubbleEl.hidden = true;
          bubbleEl.classList.remove("is-dismissing");
          clearLine();
          bubbleQuote.hidden = true;
        }
      },
      { selfOnly: true },
    );
  }

  function holdForTurn(on: boolean): void {
    turnHeld = on;
  }

  function keepOpen(on: boolean): void {
    if (keptOpen === on) return;
    keptOpen = on;
    if (!on) {
      const next = recede?.onBacklogClose() ?? "settle";
      if (next === "stay-receded" || next === "return-to-pill") return;
      if (next === "hide") {
        hideSpeech();
        return;
      }
      settleIntoDwell();
      return;
    }
    clearDwell();
    dwellArmed = false;
    recede?.onBacklogOpen();
  }

  function clearSpeechActions(): void {
    actionsShown = false;
    draw.set({ actions: [] });
    measure();
  }

  function showSpeechActions(actions: readonly SpeechAction[]): void {
    const wasShown = actionsShown;
    // The actions hold the bubble — a pending dwell must not drop it under the buttons.
    clearDwell();
    dwellArmed = false;
    if (actions.length > 0) {
      actionsShown = true;
      // A new key remounts the buttons, so a replaced list leaves no focus on the old one.
      draw.set({ actions, actionsKey: draw.get().actionsKey + 1 });
      if (voiceOnly.revealIf(true)) revealVoiceHidden();
      measure();
      hold();
      return;
    }
    clearSpeechActions();
    // The hold leaves with the actions — the bubble takes its normal dwell again.
    if (wasShown) settleIntoDwell();
  }

  function liftAboveInput(totalOffsetPx: number): void {
    // The lift shrinks the box's cap; a box at its end stays there.
    const pin = isPinnedToEnd();
    bubbleEl.style.setProperty("--yui-bubble-bottom", `${totalOffsetPx}px`);
    bubbleEl.classList.add("is-above-input");
    scrollBubbleToEnd(pin);
  }

  function resetPosition(): void {
    bubbleEl.classList.remove("is-above-input");
    bubbleEl.style.removeProperty("--yui-bubble-bottom");
  }

  function hasRestorableReply(): boolean {
    return speechRaw !== "" || !bubbleQuote.hidden;
  }

  // Hovering or focusing catches a recede mid-fade and pauses dwell on an overflowing bubble.
  function onBubbleEnter(): void {
    hovering = true;
    paging.pointer(true);
    if (recede?.catch(!keptOpen && hasRestorableReply())) {
      dwellArmed = !streaming && !deferred && !turnHeld && !revealHeld && !hold();
      return;
    }
    if (dwellArmed && bubbleEl.classList.contains("is-scrollable")) clearDwell();
  }
  function onBubbleLeave(): void {
    hovering = false;
    paging.pointer(false);
    if (focusInside) return;
    recede?.releasePointer();
    if (dwellArmed) armDwell();
  }
  function onBubbleFocusIn(): void {
    focusInside = true;
    if (recede?.catch(!keptOpen && hasRestorableReply())) {
      dwellArmed = !streaming && !deferred && !turnHeld && !revealHeld && !hold();
      return;
    }
    if (dwellArmed && bubbleEl.classList.contains("is-scrollable")) clearDwell();
  }
  function onBubbleFocusOut(event: FocusEvent): void {
    if (bubbleEl.contains(event.relatedTarget as Node | null)) return;
    focusInside = false;
    if (hovering) return;
    recede?.releasePointer();
    if (dwellArmed) armDwell();
  }

  // A click or Enter/Space on the box completes typing on the shown page or turns an unvoiced typed page.
  function activateBox(): void {
    if (!speechActive || speechRaw === "") return;
    if (typing) {
      typer.flush();
      // A click answers at once, inside the render interval too.
      if (typing) renderSpeech();
      return;
    }
    paging.click();
  }

  function onBoxClick(event: MouseEvent): void {
    if ((event.target as Element).closest("a, button, details")) return;
    activateBox();
  }

  function onBoxKeyDown(event: KeyboardEvent): void {
    if (event.key !== "Enter" && event.key !== " ") return;
    if ((event.target as Element).closest("a, button, details")) return;
    event.preventDefault();
    activateBox();
  }

  function onDisplayChange(): void {
    const mode = readDisplay();
    const decision = voiceOnly.onModeChange({
      mode,
      voiceAvailable: isVoiceAvailable(),
      progress: lineProgress(),
      hasActions: actionsShown,
      hasLink: hasRenderedLink(),
      backlogOpen: keptOpen,
    });
    if (decision === "reveal") {
      revealVoiceHidden();
      return;
    }
    if (decision === "hide") {
      typer.flush();
      enterVoiceHiddenSurface();
      return;
    }
    if (mode === "keep") {
      if (recede?.isReceding()) {
        recede.reset();
        bubbleEl.classList.add("is-visible");
      }
      if (!bubbleEl.hidden && !recede?.isReceded()) {
        clearDwell();
        dwellArmed = false;
        hold();
      }
      return;
    }
    hold();
    if (
      !voiceOnly.isHidden() &&
      !bubbleEl.hidden &&
      !recede?.isReceded() &&
      !recede?.isReceding() &&
      !dwellArmed
    ) {
      settleIntoDwell();
    }
  }

  function onImageError(event: Event): void {
    if (event.target instanceof HTMLImageElement) event.target.classList.add("is-broken");
  }

  // Dismissal outlives the utterance: the rest of a still-streaming reply must not re-open the bubble.
  function onCloseClick(): void {
    dismissed = true;
    hideSpeech();
  }

  // Surfaces aren't remounted on locale change, so the labels render again here.
  const unsubscribeLocale = subscribeLocale((locale) => draw.set({ locale }));
  const unsubscribeDisplay = subscribeDisplay?.(onDisplayChange) ?? (() => {});

  bubbleEl.addEventListener("pointerenter", onBubbleEnter);
  bubbleEl.addEventListener("pointerleave", onBubbleLeave);
  bubbleEl.addEventListener("focusin", onBubbleFocusIn);
  bubbleEl.addEventListener("focusout", onBubbleFocusOut);
  // On the persistent text slot, so it outlives the renderings and copies swapped into it; error does not bubble.
  bubbleText.addEventListener("error", onImageError, true);

  function dispose(): void {
    stopTyping();
    paging.dispose();
    clearDwell();
    cancelShowFrame();
    cancelFade?.();
    cancelFade = null;
    recede?.dispose();
    clearSpeechActions();
    unsubscribeDisplay();
    unsubscribeLocale();
    bubbleEl.removeEventListener("pointerenter", onBubbleEnter);
    bubbleEl.removeEventListener("pointerleave", onBubbleLeave);
    bubbleEl.removeEventListener("focusin", onBubbleFocusIn);
    bubbleEl.removeEventListener("focusout", onBubbleFocusOut);
    bubbleText.removeEventListener("error", onImageError, true);
    view.unmount();
  }

  return {
    beginSpeech,
    restoreSpeech,
    pushSpeech,
    speechPlayback,
    endSpeech,
    finishSpeech,
    hideSpeech,
    showSpeechActions,
    reveal,
    release,
    measure,
    holdForTurn,
    keepOpen,
    onShown(listener) {
      shownListeners.add(listener);
      return () => shownListeners.delete(listener);
    },
    liftAboveInput,
    resetPosition,
    dispose,
    frame,
    quote: bubbleQuote,
    text: bubbleText,
    pop,
    setHasBacklog(fn) {
      recede?.setHasBacklog(fn);
    },
  };
}

/** Read a CSS duration token (ms). null if absent. */
function readDurationToken(el: HTMLElement, name: string): number | null {
  const raw = getComputedStyle(el).getPropertyValue(name).trim();
  if (raw === "") return null;
  const ms = raw.endsWith("ms")
    ? parseFloat(raw)
    : raw.endsWith("s")
      ? parseFloat(raw) * 1000
      : parseFloat(raw);
  return Number.isFinite(ms) ? ms : null;
}
