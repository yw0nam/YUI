/**
 * Speech bubble — dwell/scroll/markdown/aria for streamed backend speech.
 *
 * Pure renderer — firing ≠ judgment: this only *draws* the text handed to it.
 * Judgment (whether/what to speak) is the backend's.
 */

import { createElement } from "react";
import {
  isSameUtterance,
  type PlaybackOutcome,
  type SentencePlayback,
  type UtteranceIdentity,
} from "../../contract";
import type { SpeechAction, SpeechActionOptions } from "../../io/bridge/message/message-remote";
import type { BubbleDisplay } from "../../settings/appearance/bubble-display-settings";
import { afterFadeOut } from "../fade-out/fade-out";
import { getLocale, subscribe as subscribeLocale } from "../i18n";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type BubblePagingSnapshot, createBubblePaging } from "./bubble-paging";
import { clearBubbleClasses, createBubbleRecede } from "./bubble-recede";
import { type SpeechBubbleDraw, SpeechBubbleView } from "./speech-bubble-view";
import { type BubbleLook, createSpeechLine } from "./speech-line";
import { createVoiceOnlyVisibility } from "./voice-only";

export type { BubbleLook };

interface ActionRow {
  actions: readonly SpeechAction[];
  tied: boolean;
}

const hasSameButtons = (a: readonly SpeechAction[], b: readonly SpeechAction[]): boolean =>
  a.length === b.length && a.every((x, i) => x.label === b[i].label && x.busy === b[i].busy);

/** A line taken off the bubble whole, to be drawn again as it stood. */
interface ParkedLine {
  deferred: boolean;
  finished: boolean;
  voiced: boolean;
  identity: UtteranceIdentity | null;
  voiceHidden: boolean;
  look: BubbleLook | null;
  pager: BubblePagingSnapshot;
  row: ActionRow | null;
}

export interface SpeechBubble {
  /** Reveal the bubble (empty) + caret ON. Called before streaming starts. */
  beginSpeech(
    identity?: UtteranceIdentity,
    opts?: { aside?: boolean; parks?: "new" | "keep"; written?: boolean },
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
  /** Offers in-place buttons under the current speech; an empty list drops the ones shown. `opts` ties them to one line and to a time. */
  showSpeechActions(actions: readonly SpeechAction[], opts?: SpeechActionOptions): void;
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
  /** Whether the bubble is on the screen: a line, other content, a restored reply or the open Backlog; the pill alone is not. A hide is reported just before this turns false. */
  isOnScreen(): boolean;
  /** Calls back the line's look when one of her lines starts to occupy the bubble or its look changes, null when occupation ends; dispose() sends nothing; returns the unsubscribe. */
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
  const line = createSpeechLine();
  bubbleEl.dataset.look = readLook();
  let dwellTimer: ReturnType<typeof setTimeout> | null = null;
  // Whether the user is hovering over or focusing inside the bubble.
  let hovering = false;
  let focusInside = false;
  // Whether a dwell debt remains (timer-arming can be held).
  let dwellArmed = false;
  // Whether one of her lines occupies the bubble.
  const lineOccupies = (): boolean => line.look() !== null && !voiceOnly.isHidden();
  const lineListeners = new Set<(line: { look: BubbleLook } | null) => void>();
  let reportedLineLook: BubbleLook | null = null;
  function syncLine(): void {
    const next = lineOccupies() ? line.look() : null;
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
  // The speech actions that show; `tied` ones belong to one line and are parked with it.
  let row: ActionRow | null = null;
  let actionsTimer: ReturnType<typeof setTimeout> | undefined;
  // The line a parking beginSpeech set aside for restoreSpeech.
  let parked: ParkedLine | null = null;
  // The line with a tied row that an aside plays over; it comes back when the aside leaves.
  let covered: ParkedLine | null = null;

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

  function disarmDwell(): void {
    clearDwell();
    dwellArmed = false;
  }

  function cancelPendingFade(): void {
    cancelFade?.();
    cancelFade = null;
  }

  function lineDwell(): number {
    if (!compact || line.isVoiced()) return dwell;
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
      if (covered) restoreLine({ ...covered, finished: true, deferred: false });
      else if (recede) recede.start();
      else hideSpeech();
    }, lineDwell());
  }

  function finishRecede(): void {
    disarmDwell();
    line.reset();
    voiceOnly.reset();
    notifyShown(false);
    paging.stop();
    cancelShowFrame();
    clearSpeechActions();
    line.endLook();
    if (!recede?.enterPill()) {
      clearBubbleClasses(bubbleEl);
      bubbleEl.hidden = true;
      paging.clear();
      bubbleQuote.hidden = true;
    }
    syncLine();
  }

  const hasRenderedLink = (): boolean => bubbleText.querySelector("a[href]") !== null;
  const revealsVoiceOnly = (): boolean => hasRenderedLink() || paging.isScrollMode();

  // Keeps the wrapper hidden or in the Backlog pill-only state while Voice only suppresses the reply.
  function enterVoiceHiddenSurface(): void {
    cancelShowFrame();
    cancelPendingFade();
    disarmDwell();
    if (!line.isKeptOpen() && !recede?.isHeld() && !recede?.enterPill()) {
      clearBubbleClasses(bubbleEl);
      bubbleEl.hidden = true;
    }
    syncLine();
  }

  function revealVoiceHidden(): void {
    cancelPendingFade();
    recede?.reset();
    bubbleEl.hidden = false;
    bubbleEl.classList.toggle("is-streaming", line.isStreaming());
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
    opts?: { aside?: boolean; parks?: "new" | "keep"; written?: boolean },
  ): void {
    const shown = paging.hasText() ? parkLine() : null;
    if (opts?.parks === "new") parked = shown;
    else if (opts?.parks !== "keep") parked = null;
    if (opts?.aside !== true) covered = null;
    else if (shown?.row) covered = shown;
    if (identity !== undefined || opts?.aside === true) {
      const next = readLook();
      line.setLook(next);
      bubbleEl.dataset.look = next;
    } else {
      line.endLook();
      bubbleEl.dataset.look = readLook();
    }
    const alwaysShow =
      identity === undefined ||
      opts?.aside === true ||
      opts?.written === true ||
      identity.event_name === "greeting";
    const suppress = voiceOnly.beginLine({
      alwaysShow,
      mode: readDisplay(),
      voiceAvailable: isVoiceAvailable(),
    });
    const wasRecededOpen = Boolean(recede?.isReceded() && line.isKeptOpen());
    clearDwell();
    // An old hide's fade would drop this line when its transitionend lands; drop it instead.
    cancelPendingFade();
    recede?.reset();
    if (wasRecededOpen) notifyShown(false);
    line.begin(identity ?? null);
    bubbleEl.classList.remove("is-held");
    bubbleSr.textContent = "";
    clearSpeechActions();
    paging.begin({ suppress, paused: hovering || focusInside });
    if (!line.isTurnHeld()) bubbleQuote.hidden = true;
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

  function parkLine(): ParkedLine {
    return {
      deferred: line.isDeferred(),
      finished: !line.isStreaming(),
      voiced: line.isVoiced(),
      identity: line.identity(),
      voiceHidden: voiceOnly.isHidden(),
      look: line.look(),
      pager: paging.snapshot(),
      row: row?.tied ? row : null,
    };
  }

  function restoreSpeech(): void {
    if (parked !== null) restoreLine(parked);
  }

  function restoreLine(snapshot: ParkedLine): void {
    parked = null;
    if (snapshot.row) covered = null;
    disarmDwell();
    cancelPendingFade();
    recede?.reset();
    line.restore({
      finished: snapshot.finished,
      deferred: snapshot.deferred,
      voiced: snapshot.voiced,
      identity: snapshot.identity,
    });
    line.setLook(snapshot.look);
    if (snapshot.look !== null) bubbleEl.dataset.look = snapshot.look;
    voiceOnly.beginLine({
      alwaysShow: !snapshot.voiceHidden,
      mode: readDisplay(),
      voiceAvailable: isVoiceAvailable(),
    });
    bubbleEl.classList.remove("is-streaming", "is-typing");
    bubbleSr.textContent = paging.restore(snapshot.pager, {
      streaming: line.isStreaming(),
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
    if (snapshot.row) showRow(snapshot.row);
    if (!line.isDeferred()) settleIntoDwell();
  }

  function reveal(opts?: { clearSpeech?: boolean }): void {
    disarmDwell();
    line.holdReveal();
    const wasReceding = recede?.reset() ?? false;
    const clearSpeech = Boolean(cancelFade || wasReceding || opts?.clearSpeech);
    if (clearSpeech) {
      // The fade was about to drop this speech; drop it now so it doesn't return beside the new content.
      cancelPendingFade();
      paging.stop();
      paging.clear();
      covered = null;
      line.dropSpeech(lineOccupies());
      clearSpeechActions();
      bubbleEl.classList.remove("is-streaming");
    }
    if (!line.isTurnHeld()) bubbleQuote.hidden = true;
    if (
      voiceOnly.beginReveal({
        clearSpeech,
        mode: readDisplay(),
        voiceAvailable: isVoiceAvailable(),
      })
    ) {
      if (clearSpeech) line.endLook();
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
    line.releaseReveal();
    if (line.isTurnHeld()) return;
    if (voiceOnly.isHidden()) {
      if (!hasContent && !paging.hasText() && !line.isStreaming() && !line.isDeferred()) {
        line.endLook();
        voiceOnly.clearHidden();
        if (!recede?.isReceded()) hideSpeech();
      }
      return;
    }
    if (bubbleEl.hidden || cancelFade || recede?.isReceding() || line.isDeferred()) return;
    if (line.isStreaming()) return;
    if (!hasContent && !paging.hasText()) {
      hideSpeech();
      return;
    }
    settleIntoDwell();
  }

  function pushSpeech(text: string, identity?: UtteranceIdentity, sentence?: number): void {
    if (line.isDismissed()) return;
    if (!line.isActive()) beginSpeech(identity);
    paging.push(text, sentence);
  }

  function speechPlayback(event: SentencePlayback): void {
    if (line.isDismissed() || !line.isActive()) return;
    paging.playback(event);
  }

  function endSpeech(opts?: { defer?: boolean }): void {
    if (line.isDismissed() || (!line.isActive() && recede?.isReceded())) return;
    if (!line.isActive() && bubbleEl.hidden && !paging.hasText()) return;
    // A deferred line holds the fade until playback ends — finishSpeech() arms the dwell.
    line.endStream(opts?.defer === true);
    const pin = isPinnedToEnd();
    if (!voiceOnly.isHidden()) {
      bubbleEl.hidden = false;
      bubbleEl.classList.add("is-visible");
    }
    bubbleEl.classList.remove("is-streaming");
    clearDwell();
    const announced = paging.end(line.isDeferred());
    if (bubbleSr.textContent !== announced) bubbleSr.textContent = announced;
    if (!voiceOnly.isHidden()) scrollBubbleToEnd(pin);
    if (paging.isAllTyped()) settleIntoDwell();
  }

  function finishSpeech(outcome?: PlaybackOutcome): void {
    if (!line.isDeferred()) return;
    line.finishPlayback(outcome?.played === true);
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
    const on = (holdOpen() && covered === null) || row !== null;
    bubbleEl.classList.toggle("is-held", on);
    return on;
  }

  // A settled, visible bubble takes its dwell — unless something holds it open or speech is still in flight.
  function settleIntoDwell(): void {
    if (
      voiceOnly.isHidden() ||
      hold() ||
      line.isInProgress() ||
      line.isKeptOpen() ||
      paging.isTyping() ||
      !paging.isAllTyped()
    ) {
      return;
    }
    dwellArmed = true;
    armDwell();
  }

  function hideSpeech(): void {
    disarmDwell();
    parked = null;
    covered = null;
    line.reset();
    line.endLook();
    voiceOnly.reset();
    recede?.reset();
    notifyShown(false);
    syncLine();
    paging.stop();
    cancelShowFrame();
    clearBubbleClasses(bubbleEl);
    if (compact) bubbleEl.classList.add("is-dismissing");
    clearSpeechActions();
    cancelPendingFade();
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
    if (line.holdTurn(on)) syncLine();
  }

  function keepOpen(on: boolean): void {
    if (line.isKeptOpen() === on) return;
    line.keepOpen(on);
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
    disarmDwell();
    recede?.onBacklogOpen();
  }

  function clearSpeechActions(): void {
    row = null;
    draw.set({ actions: [] });
    measure();
  }

  function showRow(next: ActionRow): void {
    // The actions hold the bubble — a pending dwell must not drop it under the buttons.
    disarmDwell();
    // A new key remounts the buttons, so a replaced list leaves no focus on the old one.
    const isRepeat = row?.tied && next.tied && hasSameButtons(row.actions, next.actions);
    row = next;
    draw.set({ actions: next.actions, actionsKey: draw.get().actionsKey + (isRepeat ? 0 : 1) });
    if (voiceOnly.revealIf(true)) revealVoiceHidden();
    measure();
    hold();
  }

  function timedRow(actions: readonly SpeechAction[], opts?: SpeechActionOptions): ActionRow {
    const next = { actions, tied: opts?.for !== undefined || opts?.tied === true };
    if (opts?.expiresMs !== undefined)
      actionsTimer = setTimeout(() => expireRow(next), opts.expiresMs);
    return next;
  }

  function expireRow(expired: ActionRow): void {
    if (row === expired) showSpeechActions([]);
    else if (covered?.row === expired) dropCoveredRow();
  }

  /** A parked line without its row does not come back by itself. */
  function dropCoveredRow(): void {
    if (covered) covered.row = null;
    covered = null;
  }

  function showSpeechActions(actions: readonly SpeechAction[], opts?: SpeechActionOptions): void {
    if (covered && (opts?.tied || (opts?.for && isSameUtterance(covered.identity, opts.for)))) {
      clearTimeout(actionsTimer);
      if (actions.length === 0) dropCoveredRow();
      else covered.row = timedRow(actions, opts);
      return;
    }
    if (opts?.for !== undefined && !isSameUtterance(line.identity(), opts.for)) return;
    // Buttons on a closed bubble would show under whatever opens it next; a receded reply can come back.
    const isClosed =
      !line.isActive() && !recede?.isReceded() && !bubbleEl.classList.contains("is-visible");
    if (actions.length > 0 && isClosed) return;
    // Nothing to drop, so the line keeps the dwell it is in.
    if (actions.length === 0 && row === null) return;
    clearTimeout(actionsTimer);
    if (actions.length > 0) {
      showRow(timedRow(actions, opts));
      return;
    }
    clearSpeechActions();
    // The hold leaves with the actions — the bubble takes its normal dwell again.
    settleIntoDwell();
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
    onInside();
  }
  function onBubbleLeave(): void {
    hovering = false;
    paging.setPaused(focusInside);
    if (focusInside) return;
    onOutside();
  }
  function onBubbleFocusIn(): void {
    focusInside = true;
    onInside();
  }
  function onBubbleFocusOut(event: FocusEvent): void {
    if (bubbleEl.contains(event.relatedTarget as Node | null)) return;
    focusInside = false;
    paging.setPaused(hovering);
    if (hovering) return;
    onOutside();
  }
  function onInside(): void {
    paging.setPaused(true);
    if (recede?.catch(!line.isKeptOpen() && hasRestorableReply())) {
      dwellArmed = !line.isInProgress() && !hold();
      return;
    }
    if (dwellArmed && bubbleEl.classList.contains("is-scrollable")) clearDwell();
  }
  function onOutside(): void {
    recede?.releasePointer();
    if (dwellArmed) armDwell();
  }

  // A click or Enter/Space on the box completes typing on the shown page or turns an unvoiced typed page.
  function onBoxClick(event: MouseEvent): void {
    if (!line.isActive() || (event.target as Element).closest("a, button, details")) return;
    paging.activate();
  }

  function onBoxKeyDown(event: KeyboardEvent): void {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (!line.isActive() || (event.target as Element).closest("a, button, details")) return;
    event.preventDefault();
    paging.activate();
  }

  function onDisplayChange(): void {
    const mode = readDisplay();
    const decision = voiceOnly.onModeChange({
      mode,
      voiceAvailable: isVoiceAvailable(),
      progress: line.progress(),
      hasActions: row !== null,
      hasLinkOrBlock: revealsVoiceOnly(),
      backlogOpen: line.isKeptOpen(),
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
        disarmDwell();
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
    line.dismiss();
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
    cancelPendingFade();
    recede?.dispose();
    clearTimeout(actionsTimer);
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
    // A line begun this frame turns visible on the next one.
    isOnScreen: () =>
      !bubbleEl.hidden &&
      (showFrame !== null || bubbleEl.classList.contains("is-visible") || line.isKeptOpen()),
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
