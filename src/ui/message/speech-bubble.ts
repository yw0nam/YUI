/**
 * Speech bubble — dwell/scroll/markdown/aria for streamed backend speech.
 *
 * Pure renderer — firing ≠ judgment: this only *draws* the text handed to it.
 * Judgment (whether/what to speak) is the backend's.
 */

import { createElement } from "react";
import type { SpeechAction, SpeechOutcome } from "../../io/bridge/message/message-remote";
import { afterFadeOut } from "../fade-out/fade-out";
import { getLocale, subscribe as subscribeLocale } from "../i18n";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type SpeechBubbleDraw, SpeechBubbleView } from "./speech-bubble-view";
import { stableMarkdown } from "./stable-markdown";
import { createStreamingMarkdown } from "./streaming-markdown";
import { createTypewriter, TYPE_MS_PER_CHAR } from "./typewriter";

export interface SpeechBubble {
  /** Reveal the bubble (empty) + caret ON. Called before streaming starts. */
  beginSpeech(): void;
  /** Append a streaming delta. */
  pushSpeech(delta: string): void;
  /**
   * Caret OFF. By default, auto-fades after dwell (also used when the full text arrives at once).
   * When defer=true, the fade is held — the bubble stays until TTS playback ends and finishSpeech() is called.
   */
  endSpeech(opts?: { defer?: boolean }): void;
  /** Playback ended: a deferred bubble takes its dwell once all of the line shows. */
  finishSpeech(outcome?: SpeechOutcome): void;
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
  /** When it returns true, speech never auto-fades — the bubble holds until dismissed or replaced. */
  keepUntilDismissed?: () => boolean;
  /** Called each time a line's typing reports all of it shown, a click-to-complete included. */
  onAllShown?: () => void;
  /** Syncs the Backlog pill's visibility and reports whether the session has lines to keep after recede. */
  hasBacklog?: () => boolean;
  /** Character-window bubble variant: recedes after dwell, uses reading-time dwell when unvoiced, and keeps the Backlog pill after recede. */
  compact?: boolean;
}

export function createSpeechBubble(
  { root, bubbleEl, bubbleSr }: SpeechBubbleElements,
  { dwellMs, keepUntilDismissed, onAllShown, hasBacklog, compact = false }: SpeechBubbleOptions = {},
): SpeechBubble & SpeechBubbleParts {
  const dwell = dwellMs ?? readDurationToken(root, "--yui-dwell") ?? DEFAULT_DWELL;
  const recedeFallbackMs =
    (readDurationToken(root, "--yui-dur-recede") ?? DEFAULT_RECEDE) + RECEDE_FALLBACK_MARGIN_MS;
  const holdOpen = (): boolean => keepUntilDismissed?.() ?? false;
  let dwellTimer: ReturnType<typeof setTimeout> | null = null;
  // Whether the fade is being held by endSpeech({ defer:true }) — finishSpeech() releases it.
  let deferred = false;
  // Whether at least one clip actually played for this line; voiced lines hold dwell, unvoiced lines hold reading time.
  let voiced = false;
  // The line's markdown as received.
  let speechRaw = "";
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
  // Held after catching a recede mid-fade or restoring from the receded pill until pointer and focus leave.
  let recedeHeld = false;
  // Whether this bubble was restored from the receded pill-only state.
  let restoredFromRecede = false;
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

  const draw = createDrawStore<SpeechBubbleDraw>({
    locale: getLocale(),
    actions: [],
    actionsKey: 0,
  });
  const view = mountReactRoot(
    bubbleEl,
    createElement(SpeechBubbleView, { store: draw, onClose: onCloseClick, onBoxClick }),
    { name: "speech-bubble" },
  );
  const frame = bubbleEl.querySelector<HTMLElement>(".yui-bubble__frame")!;
  const bubbleScroll = bubbleEl.querySelector<HTMLElement>(".yui-bubble__scroll")!;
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

  const typer = createTypewriter((count, { done }) => {
    if (!done) {
      if (count !== revealed) {
        revealed = count;
        renderThrottled();
      }
      return;
    }
    revealed = count;
    renderSpeech();
    bubbleEl.classList.remove("is-typing");
    settleIntoDwell();
    onAllShown?.();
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
    if (recedeHeld) return;
    if ((hovering || focusInside) && bubbleEl.classList.contains("is-scrollable")) return;
    dwellTimer = setTimeout(() => {
      dwellArmed = false;
      if (compact) startRecede();
      else hideSpeech();
    }, lineDwell());
  }

  // System-timed exit: dissolve gently while keeping hit-testing live so hover/focus can catch it.
  function startRecede(): void {
    if (!bubbleEl.classList.contains("is-visible")) return;
    bubbleEl.classList.remove("is-restored");
    bubbleEl.classList.add("is-receding");
    cancelFade?.();
    cancelFade = afterFadeOut(
      bubbleEl,
      () => {
        cancelFade = null;
        if (!bubbleEl.classList.contains("is-receding")) return;
        finishRecede();
      },
      { fallbackMs: recedeFallbackMs, selfOnly: true },
    );
  }

  // Keep the Backlog pill alone at the bubble's place in the character window when the session has lines.
  function enterReceded(): boolean {
    if (!compact || !hasBacklog?.()) return false;
    bubbleEl.classList.remove(
      "is-visible",
      "is-streaming",
      "is-held",
      "is-receding",
      "is-restored",
    );
    bubbleEl.classList.add("is-receded");
    bubbleEl.hidden = false;
    return true;
  }

  function finishRecede(): void {
    clearDwell();
    dwellArmed = false;
    deferred = false;
    turnHeld = false;
    keptOpen = false;
    recedeHeld = false;
    restoredFromRecede = false;
    notifyShown(false);
    stopTyping();
    lastRenderAt = Number.NEGATIVE_INFINITY;
    cancelShowFrame();
    clearSpeechActions();
    if (enterReceded()) return;
    bubbleEl.classList.remove(
      "is-visible",
      "is-streaming",
      "is-held",
      "is-receding",
      "is-receded",
      "is-restored",
    );
    bubbleEl.hidden = true;
    clearLine();
    bubbleQuote.hidden = true;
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
    if (pin) bubbleScroll.scrollTop = bubbleScroll.scrollHeight;
    measure();
  }

  function measure(): void {
    bubbleEl.classList.toggle(
      "is-scrollable",
      bubbleScroll.scrollHeight > bubbleScroll.clientHeight,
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
    const source = final ? speechRaw : stableMarkdown(speechRaw);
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
    scrollBubbleToEnd(pin);
  }

  // The last reveal inside the interval still renders once the interval passes.
  function renderThrottled(): void {
    const wait = lastRenderAt + SPEECH_RENDER_INTERVAL_MS - performance.now();
    if (wait <= 0) renderSpeech();
    else renderTimer ??= setTimeout(renderSpeech, wait);
  }

  // Drops the line's typing: no reveal or caret outlives it.
  function stopTyping(): void {
    typer.stop();
    clearRenderTimer();
    clearParseTimer();
    bubbleEl.classList.remove("is-typing");
  }

  // Drops the line's text and its rendering.
  function clearLine(): void {
    speechRaw = "";
    markdown = createStreamingMarkdown();
    bubbleText.replaceChildren();
  }

  function beginSpeech(): void {
    const wasRecededOpen = bubbleEl.classList.contains("is-receded") && keptOpen;
    clearDwell();
    // An old hide's fade would drop this line when its transitionend lands; drop it instead.
    cancelFade?.();
    cancelFade = null;
    if (wasRecededOpen) notifyShown(false);
    deferred = false;
    voiced = false;
    dismissed = false;
    revealHeld = false;
    keptOpen = false;
    recedeHeld = false;
    restoredFromRecede = false;
    bubbleEl.classList.remove(
      "is-held",
      "is-receding",
      "is-receded",
      "is-restored",
      "is-dismissing",
    );
    clearLine();
    revealed = 0;
    lastRenderAt = Number.NEGATIVE_INFINITY;
    lastParseAt = Number.NEGATIVE_INFINITY;
    clearRenderTimer();
    clearParseTimer();
    bubbleSr.textContent = "";
    clearSpeechActions();
    typer.begin();
    if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches) typer.flush();
    if (!turnHeld) bubbleQuote.hidden = true;
    bubbleEl.hidden = false;
    bubbleEl.classList.add("is-streaming", "is-typing");
    showNextFrame();
    notifyShown(true);
  }

  function reveal(opts?: { clearSpeech?: boolean }): void {
    clearDwell();
    dwellArmed = false;
    revealHeld = true;
    recedeHeld = false;
    restoredFromRecede = false;
    bubbleEl.classList.remove("is-receding", "is-receded", "is-restored", "is-dismissing");
    if (cancelFade || opts?.clearSpeech) {
      // The fade was about to drop this speech; drop it now so it doesn't return beside the new content.
      cancelFade?.();
      cancelFade = null;
      stopTyping();
      clearLine();
      voiced = false;
      clearSpeechActions();
      bubbleEl.classList.remove("is-streaming");
    }
    if (!turnHeld) bubbleQuote.hidden = true;
    bubbleEl.hidden = false;
    showNextFrame();
    notifyShown(true);
  }

  function release(hasContent: boolean): void {
    revealHeld = false;
    if (turnHeld) return;
    if (bubbleEl.hidden || cancelFade || deferred) return;
    if (bubbleEl.classList.contains("is-streaming")) return;
    if (!hasContent && speechRaw === "") {
      hideSpeech();
      return;
    }
    settleIntoDwell();
  }

  function pushSpeech(delta: string): void {
    if (dismissed) return;
    if (bubbleEl.hidden || bubbleEl.classList.contains("is-receded")) beginSpeech();
    speechRaw += delta;
    parseThrottled();
  }

  function endSpeech(opts?: { defer?: boolean }): void {
    if (dismissed || bubbleEl.classList.contains("is-receded")) return;
    if (bubbleEl.hidden && speechRaw === "") return;
    const pin = isPinnedToEnd();
    bubbleEl.hidden = false;
    bubbleEl.classList.add("is-visible");
    bubbleEl.classList.remove("is-streaming");
    scrollBubbleToEnd(pin);
    // The line is whole now: render all of it, and announce it once — not on every delta or barge-in re-call.
    parse(true);
    const announced = markdown.announcement();
    if (bubbleSr.textContent !== announced) bubbleSr.textContent = announced;
    clearDwell();
    // A deferred line holds the fade until playback ends — finishSpeech() arms the dwell.
    deferred = opts?.defer === true;
    // Reports done at once when all of it already shows, which settles the bubble into its dwell.
    typer.end();
  }

  function finishSpeech(outcome?: SpeechOutcome): void {
    if (!deferred) return;
    deferred = false;
    voiced = outcome?.played === true;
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
      hold() ||
      deferred ||
      revealHeld ||
      turnHeld ||
      keptOpen ||
      bubbleEl.classList.contains("is-streaming") ||
      bubbleEl.classList.contains("is-typing")
    ) {
      return;
    }
    dwellArmed = true;
    armDwell();
  }

  function hideSpeech(): void {
    clearDwell();
    dwellArmed = false;
    deferred = false;
    turnHeld = false;
    keptOpen = false;
    recedeHeld = false;
    restoredFromRecede = false;
    notifyShown(false);
    stopTyping();
    lastRenderAt = Number.NEGATIVE_INFINITY;
    cancelShowFrame();
    bubbleEl.classList.remove(
      "is-visible",
      "is-streaming",
      "is-held",
      "is-receding",
      "is-receded",
      "is-restored",
    );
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
      if (bubbleEl.classList.contains("is-receded")) return;
      if (restoredFromRecede) {
        restoredFromRecede = false;
        recedeHeld = false;
        if (!enterReceded()) hideSpeech();
        return;
      }
      settleIntoDwell();
      return;
    }
    clearDwell();
    dwellArmed = false;
    if (bubbleEl.classList.contains("is-receding")) {
      cancelFade?.();
      cancelFade = null;
      bubbleEl.classList.remove("is-receding");
      bubbleEl.classList.add("is-restored");
    }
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

  // Catch a recede in flight, or restore the recent reply from the receded Backlog pill.
  function catchRecede(): boolean {
    if (!compact) return false;
    if (bubbleEl.classList.contains("is-receding")) {
      cancelFade?.();
      cancelFade = null;
      bubbleEl.classList.remove("is-receding");
      bubbleEl.classList.add("is-restored");
      recedeHeld = true;
      dwellArmed = true;
      return true;
    }
    if (bubbleEl.classList.contains("is-receded") && !keptOpen && hasRestorableReply()) {
      bubbleEl.classList.remove("is-receded");
      bubbleEl.classList.add("is-visible", "is-restored");
      recedeHeld = true;
      restoredFromRecede = true;
      dwellArmed = true;
      return true;
    }
    return false;
  }

  // Hovering or focusing catches a recede mid-fade and pauses dwell on an overflowing bubble.
  function onBubbleEnter(): void {
    hovering = true;
    if (catchRecede()) return;
    if (dwellArmed && bubbleEl.classList.contains("is-scrollable")) clearDwell();
  }
  function onBubbleLeave(): void {
    hovering = false;
    if (focusInside) return;
    recedeHeld = false;
    if (dwellArmed) armDwell();
  }
  function onBubbleFocusIn(): void {
    focusInside = true;
    if (catchRecede()) return;
    if (dwellArmed && bubbleEl.classList.contains("is-scrollable")) clearDwell();
  }
  function onBubbleFocusOut(event: FocusEvent): void {
    if (bubbleEl.contains(event.relatedTarget as Node | null)) return;
    focusInside = false;
    if (hovering) return;
    recedeHeld = false;
    if (dwellArmed) armDwell();
  }

  // A click on the line shows the rest of it at once; links, buttons and the reasoning disclosure keep their own click.
  function onBoxClick(event: MouseEvent): void {
    if (!bubbleEl.classList.contains("is-typing")) return;
    if ((event.target as Element).closest("a, button, details")) return;
    typer.flush();
    // A click answers at once, inside the render interval too.
    renderSpeech();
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

  bubbleEl.addEventListener("pointerenter", onBubbleEnter);
  bubbleEl.addEventListener("pointerleave", onBubbleLeave);
  bubbleEl.addEventListener("focusin", onBubbleFocusIn);
  bubbleEl.addEventListener("focusout", onBubbleFocusOut);
  // On the persistent text slot, so it outlives the renderings and copies swapped into it; error does not bubble.
  bubbleText.addEventListener("error", onImageError, true);

  function dispose(): void {
    stopTyping();
    clearDwell();
    cancelShowFrame();
    cancelFade?.();
    cancelFade = null;
    clearSpeechActions();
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
    pushSpeech,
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
