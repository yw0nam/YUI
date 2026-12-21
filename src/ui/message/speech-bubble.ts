/**
 * Speech bubble — dwell/scroll/markdown/aria for streamed backend speech.
 *
 * Pure renderer — firing ≠ judgment: this only *draws* the text handed to it.
 * Judgment (whether/what to speak) is the backend's.
 */

import { createElement } from "react";
import type { PlaybackOutcome, SentencePlayback, UtteranceIdentity } from "../../contract";
import type { SpeechAction } from "../../io/bridge/message/message-remote";
import type { BubbleDisplay } from "../../settings/appearance/bubble-display-settings";
import { afterFadeOut } from "../fade-out/fade-out";
import { getLocale, subscribe as subscribeLocale } from "../i18n";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type BubblePagingSnapshot, createBubblePaging } from "./bubble-paging";
import { clearBubbleClasses, createBubbleRecede } from "./bubble-recede";
import { type SpeechBubbleDraw, SpeechBubbleView } from "./speech-bubble-view";
import { createVoiceOnlyVisibility } from "./voice-only";

export type BubbleLook = "cloud" | "paper";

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
  /** Calls back the line's look when one of her lines starts to occupy the bubble or its look changes, null when occupation ends; returns the unsubscribe. */
  onLineChange(listener: (line: { look: BubbleLook } | null) => void): () => void;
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
// If the user is within this many px of the bottom, treat as pinned for auto-scroll.
const SCROLL_PIN_SLACK_PX = 8;

interface SpeechBubbleOptions {
  /** dwell (config value) override. Default = --yui-dwell token. */
  dwellMs?: number;
  /** Bubble display mode ("recede" | "keep" | "voice_only"). Default = "recede". */
  display?: () => BubbleDisplay;
  /** Bubble look ("cloud" | "paper"). Default = "cloud". */
  look?: () => BubbleLook;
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
    look,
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
  const readLook = (): BubbleLook => look?.() ?? "cloud";
  const isVoiceAvailable = (): boolean => voiceAvailable?.() ?? false;
  const voiceOnly = createVoiceOnlyVisibility();
  bubbleEl.dataset.look = readLook();
  let dwellTimer: ReturnType<typeof setTimeout> | null = null;
  // Separate line lifecycle from visibility so Voice only keeps quote/text/sr state while hidden.
  let speechActive = false;
  let streaming = false;
  // Whether the fade is being held by endSpeech({ defer:true }) — finishSpeech() releases it.
  let deferred = false;
  // Whether at least one clip actually played for this line; voiced lines hold dwell, unvoiced lines hold reading time.
  let voiced = false;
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
  // Look of her line on the bubble, null when no line of hers is on it.
  let lineLook: BubbleLook | null = null;
  // Whether a held quote reveal cleared her occupying line and no line of hers has begun since.
  let heldLineCleared = false;
  // Whether one of her lines occupies the bubble.
  const lineOccupies = (): boolean => lineLook !== null && !voiceOnly.isHidden();
  const lineListeners = new Set<(line: { look: BubbleLook } | null) => void>();
  let reportedLineLook: BubbleLook | null = null;
  function syncLine(): void {
    const next = lineOccupies() ? lineLook : null;
    if (next === reportedLineLook) return;
    reportedLineLook = next;
    const value = next === null ? null : { look: next };
    for (const listener of lineListeners) listener(value);
  }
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
    deferred: boolean;
    finished: boolean;
    voiced: boolean;
    voiceHidden: boolean;
    look: BubbleLook | null;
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
    bubbleText,
    measureEl,
    host: {
      isHidden: () => voiceOnly.isHidden(),
      onDraw: (patch) => draw.set(patch),
      onRender(paint) {
        // Measure before updating — don't yank down a user who has scrolled up to read.
        const pin = isPinnedToEnd();
        paint();
        if (voiceOnly.revealIf(revealsVoiceOnly())) {
          revealVoiceHidden();
          return;
        }
        if (!voiceOnly.isHidden()) scrollBubbleToEnd(pin);
      },
      onAllTyped() {
        settleIntoDwell();
        onAllShown?.();
      },
    },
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
    paging.stop();
    cancelShowFrame();
    clearSpeechActions();
    lineLook = null;
    heldLineCleared = false;
    if (recede?.enterPill()) {
      syncLine();
      return;
    }
    clearBubbleClasses(bubbleEl);
    bubbleEl.hidden = true;
    paging.clear();
    bubbleQuote.hidden = true;
    syncLine();
  }

  const hasRenderedLink = (): boolean => bubbleText.querySelector("a[href]") !== null;
  const revealsVoiceOnly = (): boolean => hasRenderedLink() || paging.isScrollMode();
  const lineProgress = () => ({ streaming, deferred, turnHeld, revealHeld });

  // Keeps the wrapper hidden or in the Backlog pill-only state while Voice only suppresses the reply.
  function enterVoiceHiddenSurface(): void {
    cancelShowFrame();
    cancelFade?.();
    cancelFade = null;
    clearDwell();
    dwellArmed = false;
    if (!keptOpen && !recede?.isHeld() && !recede?.enterPill()) {
      clearBubbleClasses(bubbleEl);
      bubbleEl.hidden = true;
    }
    syncLine();
  }

  function revealVoiceHidden(): void {
    cancelFade?.();
    cancelFade = null;
    recede?.reset();
    bubbleEl.hidden = false;
    bubbleEl.classList.toggle("is-streaming", streaming);
    paging.remeasure();
    bubbleEl.classList.toggle("is-typing", paging.isTyping());
    showNextFrame();
    notifyShown(true);
    syncLine();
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

  function beginSpeech(
    identity?: UtteranceIdentity,
    opts?: { aside?: boolean; parks?: "new" | "keep" },
  ): void {
    if (opts?.parks === "new") {
      parked = paging.hasText()
        ? {
            deferred,
            finished: !streaming,
            voiced,
            voiceHidden: voiceOnly.isHidden(),
            look: lineLook,
            pager: paging.snapshot(),
          }
        : null;
    } else if (opts?.parks !== "keep") {
      parked = null;
    }
    heldLineCleared = false;
    if (identity !== undefined || opts?.aside === true) {
      lineLook = readLook();
      bubbleEl.dataset.look = lineLook;
    } else {
      lineLook = null;
      bubbleEl.dataset.look = readLook();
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
    deferred = false;
    voiced = false;
    dismissed = false;
    revealHeld = false;
    keptOpen = false;
    bubbleEl.classList.remove("is-held");
    bubbleSr.textContent = "";
    clearSpeechActions();
    paging.begin({ suppress, paused: hovering || focusInside });
    if (!turnHeld) bubbleQuote.hidden = true;
    if (suppress) {
      enterVoiceHiddenSurface();
      return;
    }
    bubbleEl.hidden = false;
    bubbleEl.classList.add("is-streaming", "is-typing");
    showNextFrame();
    notifyShown(true);
    syncLine();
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
    deferred = snapshot.deferred;
    voiced = snapshot.voiced;
    lineLook = snapshot.look;
    heldLineCleared = false;
    if (lineLook !== null) bubbleEl.dataset.look = lineLook;
    dismissed = false;
    voiceOnly.beginLine({
      alwaysShow: !snapshot.voiceHidden,
      mode: readDisplay(),
      voiceAvailable: isVoiceAvailable(),
    });
    bubbleEl.classList.remove("is-streaming", "is-typing");
    bubbleSr.textContent = paging.restore(snapshot.pager, {
      streaming,
      paused: hovering || focusInside,
    });
    if (voiceOnly.isHidden()) {
      enterVoiceHiddenSurface();
      return;
    }
    bubbleEl.hidden = false;
    bubbleEl.classList.add("is-visible");
    // Its pages were cut for the cap it had when parked; the cap may have moved since.
    paging.recut();
    showNextFrame();
    notifyShown(true);
    syncLine();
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
      paging.stop();
      paging.clear();
      speechActive = false;
      streaming = false;
      voiced = false;
      if (turnHeld && lineOccupies()) {
        heldLineCleared = true;
      } else {
        lineLook = null;
        heldLineCleared = false;
      }
      syncLine();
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
      if (clearSpeech) {
        lineLook = null;
        heldLineCleared = false;
      }
      enterVoiceHiddenSurface();
      return;
    }
    if (!lineOccupies()) bubbleEl.dataset.look = readLook();
    bubbleEl.hidden = false;
    showNextFrame();
    notifyShown(true);
    syncLine();
  }

  function release(hasContent: boolean): void {
    revealHeld = false;
    if (turnHeld) return;
    if (voiceOnly.isHidden()) {
      if (!hasContent && !paging.hasText() && !streaming && !deferred) {
        lineLook = null;
        heldLineCleared = false;
        voiceOnly.clearHidden();
        if (!recede?.isReceded()) hideSpeech();
      }
      return;
    }
    if (bubbleEl.hidden || cancelFade || recede?.isReceding() || deferred) return;
    if (streaming) return;
    if (!hasContent && !paging.hasText()) {
      hideSpeech();
      return;
    }
    settleIntoDwell();
  }

  function pushSpeech(text: string, identity?: UtteranceIdentity, sentence?: number): void {
    if (dismissed) return;
    if (!speechActive) beginSpeech(identity);
    paging.push(text, sentence);
  }

  function speechPlayback(event: SentencePlayback): void {
    if (dismissed || !speechActive) return;
    paging.playback(event);
  }

  function endSpeech(opts?: { defer?: boolean }): void {
    if (dismissed || (!speechActive && recede?.isReceded())) return;
    if (!speechActive && bubbleEl.hidden && !paging.hasText()) return;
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
    const announced = paging.end(deferred);
    if (bubbleSr.textContent !== announced) bubbleSr.textContent = announced;
    if (!voiceOnly.isHidden()) scrollBubbleToEnd(pin);
    if (paging.isAllTyped()) settleIntoDwell();
  }

  function finishSpeech(outcome?: PlaybackOutcome): void {
    if (!deferred) return;
    deferred = false;
    voiced = outcome?.played === true;
    paging.finish();
    const decision = voiceOnly.onFinish(outcome);
    if (decision === "reveal") {
      revealVoiceHidden();
      return;
    }
    if (decision === "keep-hidden") {
      if (bubbleEl.classList.contains("is-visible")) {
        voiceOnly.clearHidden();
        syncLine();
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
      paging.isTyping() ||
      !paging.isAllTyped()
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
    lineLook = null;
    heldLineCleared = false;
    voiceOnly.reset();
    deferred = false;
    turnHeld = false;
    keptOpen = false;
    lineLook = null;
    heldLineCleared = false;
    recede?.reset();
    notifyShown(false);
    syncLine();
    paging.stop();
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
          paging.clear();
          bubbleQuote.hidden = true;
        }
      },
      { selfOnly: true },
    );
  }

  function holdForTurn(on: boolean): void {
    turnHeld = on;
    if (!on && heldLineCleared) {
      heldLineCleared = false;
      lineLook = null;
      syncLine();
    }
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
    paging.recut();
    scrollBubbleToEnd(pin);
  }

  function resetPosition(): void {
    bubbleEl.classList.remove("is-above-input");
    bubbleEl.style.removeProperty("--yui-bubble-bottom");
    paging.recut();
  }

  function hasRestorableReply(): boolean {
    return paging.hasText() || !bubbleQuote.hidden;
  }

  // Hovering or focusing catches a recede mid-fade and pauses dwell on an overflowing bubble.
  function onBubbleEnter(): void {
    hovering = true;
    paging.setPaused(true);
    if (recede?.catch(!keptOpen && hasRestorableReply())) {
      dwellArmed = !streaming && !deferred && !turnHeld && !revealHeld && !hold();
      return;
    }
    if (dwellArmed && bubbleEl.classList.contains("is-scrollable")) clearDwell();
  }
  function onBubbleLeave(): void {
    hovering = false;
    paging.setPaused(focusInside);
    if (focusInside) return;
    recede?.releasePointer();
    if (dwellArmed) armDwell();
  }
  function onBubbleFocusIn(): void {
    focusInside = true;
    paging.setPaused(true);
    if (recede?.catch(!keptOpen && hasRestorableReply())) {
      dwellArmed = !streaming && !deferred && !turnHeld && !revealHeld && !hold();
      return;
    }
    if (dwellArmed && bubbleEl.classList.contains("is-scrollable")) clearDwell();
  }
  function onBubbleFocusOut(event: FocusEvent): void {
    if (bubbleEl.contains(event.relatedTarget as Node | null)) return;
    focusInside = false;
    paging.setPaused(hovering);
    if (hovering) return;
    recede?.releasePointer();
    if (dwellArmed) armDwell();
  }

  // A click or Enter/Space on the box completes typing on the shown page or turns an unvoiced typed page.
  function onBoxClick(event: MouseEvent): void {
    if (!speechActive || (event.target as Element).closest("a, button, details")) return;
    paging.activate();
  }

  function onBoxKeyDown(event: KeyboardEvent): void {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (!speechActive || (event.target as Element).closest("a, button, details")) return;
    event.preventDefault();
    paging.activate();
  }

  function onDisplayChange(): void {
    const mode = readDisplay();
    const decision = voiceOnly.onModeChange({
      mode,
      voiceAvailable: isVoiceAvailable(),
      progress: lineProgress(),
      hasActions: actionsShown,
      hasLinkOrBlock: revealsVoiceOnly(),
      backlogOpen: keptOpen,
    });
    if (decision === "reveal") {
      revealVoiceHidden();
      return;
    }
    if (decision === "hide") {
      paging.flush();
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
    onLineChange(listener) {
      lineListeners.add(listener);
      return () => lineListeners.delete(listener);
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
