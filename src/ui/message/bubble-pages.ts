/** Cuts a reply's sentences into pages that fit the bubble's box and decides when the next page shows. */

import type { SentencePlayback } from "../../contract";
import { hasCodeOrTable, markdownInlineSpans } from "../markdown/markdown";

export interface BubblePagesFitContext {
  first: boolean;
  clamped: boolean;
}

export interface BubblePagesScheduler {
  now(): number;
  schedule(fn: () => void, ms: number): () => void;
}

export interface BubblePageState {
  readonly page: number;
  readonly raw: string;
  readonly quote: boolean;
  readonly quoteClamped: boolean;
  readonly hasMore: boolean;
  readonly scroll: boolean;
  readonly typed: boolean;
  readonly allTyped: boolean;
}

export type BubblePageClick = "complete" | "turn" | "none";

export interface BubblePagesOptions {
  fits(raw: string, ctx: BubblePagesFitContext): boolean;
  scheduler: BubblePagesScheduler;
  onChange?: (state: BubblePageState) => void;
}

interface Page {
  from: number;
  raw: string;
  lastSentence: number | undefined;
  charsThrough: number;
  sentenceChars: number;
  sentenceEnd: boolean;
  scroll: boolean;
}

interface Entry {
  readonly text: string;
  readonly sentence: number | undefined;
}

type PlaybackRecord =
  | { status: "start"; startedAt: number; durationMs: number }
  | { status: "end" | "skip" };

export interface BubblePagesSnapshot {
  readonly entries: ReadonlyArray<Entry>;
  readonly pages: ReadonlyArray<Readonly<Page>>;
  readonly accumulatedRaw: string;
  readonly shown: number;
  readonly quoteClamped: boolean;
  readonly scrollMode: boolean;
  readonly streamEnded: boolean;
  readonly playbackEnded: boolean;
  readonly shownTyped: boolean;
  readonly playback: ReadonlyArray<readonly [number, PlaybackRecord]>;
  readonly playing: ReadonlyArray<number>;
}

export interface BubblePages {
  add(text: string, sentence?: number): void;
  recut(): void;
  playback(event: SentencePlayback): void;
  typed(): void;
  ended(opts?: { defer?: boolean }): void;
  pointer(over: boolean): void;
  click(): BubblePageClick;
  state(): BubblePageState;
  /** True once the reply holds a fenced code block or a table. */
  isScrollMode(): boolean;
  snapshot(): BubblePagesSnapshot;
  restore(snapshot: BubblePagesSnapshot): void;
  dispose(): void;
}

const CLAUSE_MARK = /[、，,;；:：]\s*/g;
const WORD_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "word" });
const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "grapheme" });
// Unvoiced page hold: at least 2 s, or characters / 8 per second.
const READ_HOLD_FLOOR_MS = 2000;
const READ_HOLD_CHARS_PER_SEC = 8;

function avoidSpan(spans: ReadonlyArray<readonly [number, number]>, index: number): number {
  for (const [start, end] of spans) {
    if (start < index && index < end) return start;
  }
  return index;
}

function insideSpan(spans: ReadonlyArray<readonly [number, number]>, index: number): boolean {
  for (const [start, end] of spans) {
    if (start <= index && index < end) return true;
  }
  return false;
}

function nearestWithin(
  edges: readonly number[],
  limit: number,
  target: number,
): number | undefined {
  let chosen: number | undefined;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const edge of edges) {
    if (edge <= 0 || edge > limit) continue;
    const dist = Math.abs(edge - target);
    if (dist < bestDist) {
      bestDist = dist;
      chosen = edge;
    }
  }
  return chosen;
}

// Finds where to cut an oversized sentence without splitting a Markdown span or grapheme cluster.
function splitCut(
  rest: string,
  fits: (raw: string, ctx: BubblePagesFitContext) => boolean,
  ctx: BubblePagesFitContext,
  hint: number,
): { cut: number; best: number } {
  const spans = markdownInlineSpans(rest);
  const safeGraphemes: number[] = [];
  for (const { index } of GRAPHEME_SEGMENTER.segment(rest)) {
    if (index > 0 && avoidSpan(spans, index) === index) safeGraphemes.push(index);
  }
  if (safeGraphemes.length === 0) return { cut: rest.length, best: rest.length };

  let lo = 0;
  let hi = safeGraphemes.length - 1;
  let bestIdx = -1;
  // Bracket the page boundary from a small or previous-page estimate so long remainders are not laid out repeatedly.
  let probe = hint > 0 ? Math.min(hi, hint) : Math.min(hi, 48);
  let step = hint > 0 ? Math.max(8, hint >> 2) : 48;
  while (probe <= hi && fits(rest.slice(0, safeGraphemes[probe]), ctx)) {
    bestIdx = probe;
    lo = probe + 1;
    if (probe === hi) break;
    probe = Math.min(hi, probe + step);
    step *= 2;
  }
  if (probe <= hi && bestIdx < probe) hi = probe - 1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (fits(rest.slice(0, safeGraphemes[mid]), ctx)) {
      bestIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  // Even the smallest safe prefix overflows: keep it whole to guarantee progress without breaking syntax.
  if (bestIdx < 0) return { cut: safeGraphemes[0], best: safeGraphemes[0] };

  const best = safeGraphemes[bestIdx];
  const even = Math.ceil(rest.length / Math.ceil(rest.length / best));

  const clauses: number[] = [];
  for (const match of rest.matchAll(CLAUSE_MARK)) {
    if (match.index !== undefined && !insideSpan(spans, match.index)) {
      clauses.push(avoidSpan(spans, match.index + match[0].length));
    }
  }
  const clauseCut = nearestWithin(clauses, best, even);
  if (clauseCut !== undefined) return { cut: clauseCut, best: bestIdx };

  const words: number[] = [];
  for (const seg of WORD_SEGMENTER.segment(rest)) {
    if (seg.isWordLike && seg.index > 0) words.push(avoidSpan(spans, seg.index));
  }
  const wordCut = nearestWithin(words, best, even);
  if (wordCut !== undefined) return { cut: wordCut, best: bestIdx };

  return { cut: nearestWithin(safeGraphemes, best, even) ?? best, best: bestIdx };
}

function sameState(a: BubblePageState, b: BubblePageState): boolean {
  return (
    a.page === b.page &&
    a.raw === b.raw &&
    a.quote === b.quote &&
    a.quoteClamped === b.quoteClamped &&
    a.hasMore === b.hasMore &&
    a.scroll === b.scroll &&
    a.typed === b.typed &&
    a.allTyped === b.allTyped
  );
}

export function createBubblePages({ fits, scheduler, onChange }: BubblePagesOptions): BubblePages {
  let entries: Entry[] = [];
  let pages: Page[] = [];
  let accumulatedRaw = "";
  let shown = 0;
  let quoteClamped = false;
  let scrollMode = false;
  let streamEnded = false;
  let playbackEnded = false;
  let shownTyped = false;
  let pointerOver = false;
  let playbackMap = new Map<number, PlaybackRecord>();
  let playing = new Set<number>();

  let cancelTimer: (() => void) | null = null;
  let timerKind: "split" | "hold" | null = null;
  let holdRemainingMs: number | null = null;
  let holdStartedAt: number | null = null;
  let disposed = false;

  function readState(): BubblePageState {
    const current = pages[shown];
    return {
      page: shown,
      raw: current?.raw ?? "",
      quote: shown === 0,
      quoteClamped,
      hasMore: shown < pages.length - 1,
      scroll: current?.scroll ?? false,
      typed: shownTyped,
      allTyped: pages.length > 0 && shown === pages.length - 1 && streamEnded && shownTyped,
    };
  }

  let lastEmitted: BubblePageState = readState();

  function emitIfChanged(): void {
    const next = readState();
    if (sameState(next, lastEmitted)) return;
    lastEmitted = next;
    onChange?.(next);
  }

  function clearTimer(): void {
    cancelTimer?.();
    cancelTimer = null;
    timerKind = null;
    holdStartedAt = null;
  }

  function resetHold(): void {
    clearTimer();
    holdRemainingMs = null;
  }

  function turnTo(nextPage: number): void {
    resetHold();
    shown = nextPage;
    shownTyped = false;
  }

  function isUnvoiced(page: Page): boolean {
    if (page.lastSentence === undefined) return true;
    const record = playbackMap.get(page.lastSentence);
    if (record?.status === "skip") return true;
    return playbackEnded && record?.status !== "end";
  }

  function syncTurn(): void {
    if (disposed) return;
    while (shown < pages.length - 1) {
      const page = pages[shown];
      if (page.scroll) break;

      const record =
        page.lastSentence !== undefined ? playbackMap.get(page.lastSentence) : undefined;
      if (record?.status === "end") {
        turnTo(shown + 1);
        continue;
      }

      if (!page.sentenceEnd && record?.status === "start" && !playbackEnded) {
        const due = record.startedAt + record.durationMs * (page.charsThrough / page.sentenceChars);
        const wait = due - scheduler.now();
        if (wait <= 0) {
          turnTo(shown + 1);
          continue;
        }
        clearTimer();
        timerKind = "split";
        cancelTimer = scheduler.schedule(() => {
          cancelTimer = null;
          timerKind = null;
          if (disposed) return;
          turnTo(shown + 1);
          syncTurn();
          emitIfChanged();
        }, wait);
        return;
      }

      if (isUnvoiced(page)) {
        if (!shownTyped) {
          clearTimer();
          return;
        }
        if (holdRemainingMs === null) {
          holdRemainingMs = Math.max(
            READ_HOLD_FLOOR_MS,
            (page.raw.length / READ_HOLD_CHARS_PER_SEC) * 1000,
          );
        }
        if (pointerOver) return;
        if (timerKind === "hold") return;
        clearTimer();
        if (holdRemainingMs <= 0) {
          turnTo(shown + 1);
          continue;
        }
        timerKind = "hold";
        holdStartedAt = scheduler.now();
        cancelTimer = scheduler.schedule(() => {
          cancelTimer = null;
          timerKind = null;
          holdStartedAt = null;
          holdRemainingMs = null;
          if (disposed) return;
          turnTo(shown + 1);
          syncTurn();
          emitIfChanged();
        }, holdRemainingMs);
        return;
      }

      clearTimer();
      return;
    }
    resetHold();
  }

  function fitsOn(raw: string, first: boolean): boolean {
    if (first && !quoteClamped) {
      if (fits(raw, { first: true, clamped: false })) return true;
      quoteClamped = true;
      return fits(raw, { first: true, clamped: true });
    }
    return fits(raw, { first, clamped: quoteClamped });
  }

  function appendToLast(text: string, sentence: number | undefined, scroll: boolean): void {
    const last = pages[pages.length - 1];
    if (scroll) last.scroll = true;
    last.raw += text;
    last.lastSentence = sentence;
    last.charsThrough = text.length;
    last.sentenceChars = text.length;
    last.sentenceEnd = true;
    if (shown === pages.length - 1) {
      shownTyped = false;
      resetHold();
    }
  }

  function appendEntry(text: string, sentence: number | undefined): void {
    const entryStart = accumulatedRaw.length;
    accumulatedRaw += text;
    if (!scrollMode && hasCodeOrTable(accumulatedRaw)) scrollMode = true;

    if (scrollMode) {
      if (pages.length === 0) {
        pages.push({
          from: entryStart,
          raw: text,
          lastSentence: sentence,
          charsThrough: text.length,
          sentenceChars: text.length,
          sentenceEnd: true,
          scroll: true,
        });
      } else {
        appendToLast(text, sentence, true);
      }
      return;
    }

    if (pages.length > 0) {
      const last = pages[pages.length - 1];
      if (fitsOn(last.raw + text, pages.length === 1)) {
        appendToLast(text, sentence, false);
        return;
      }
    }

    let pos = 0;
    let hint = 0;
    const total = text.length;
    while (pos < total) {
      const first = pages.length === 0;
      const rest = text.slice(pos);
      if (fitsOn(rest, first)) {
        pages.push({
          from: entryStart + pos,
          raw: rest,
          lastSentence: sentence,
          charsThrough: total,
          sentenceChars: total,
          sentenceEnd: true,
          scroll: false,
        });
        pos = total;
      } else {
        const { cut, best } = splitCut(rest, fits, { first, clamped: quoteClamped }, hint);
        hint = best;
        const partStart = entryStart + pos;
        pos += cut;
        pages.push({
          from: partStart,
          raw: rest.slice(0, cut),
          lastSentence: sentence,
          charsThrough: pos,
          sentenceChars: total,
          sentenceEnd: pos === total,
          scroll: false,
        });
      }
    }
  }

  return {
    add(text, sentence) {
      if (text === "") return;
      entries.push({ text, sentence });
      appendEntry(text, sentence);
      syncTurn();
      emitIfChanged();
    },

    recut() {
      if (disposed || entries.length === 0) return;
      const prevPage = pages[shown];
      const prevFrom = prevPage?.from ?? 0;
      const prevRaw = prevPage?.raw ?? "";
      const prevTyped = shownTyped;

      resetHold();
      pages = [];
      accumulatedRaw = "";
      quoteClamped = false;
      scrollMode = false;
      for (const entry of entries) appendEntry(entry.text, entry.sentence);

      let nextShown = 0;
      for (let i = 0; i < pages.length; i++) {
        if (pages[i]!.from <= prevFrom) nextShown = i;
        else break;
      }
      shown = nextShown;
      const nextRaw = pages[shown]?.raw ?? "";
      shownTyped = prevTyped && (nextRaw === prevRaw || prevRaw.startsWith(nextRaw));

      syncTurn();
      emitIfChanged();
    },

    playback(event) {
      if (event.type === "start") {
        playbackMap.set(event.sentence, {
          status: "start",
          startedAt: scheduler.now(),
          durationMs: event.durationMs,
        });
        playing.add(event.sentence);
      } else {
        playbackMap.set(event.sentence, { status: event.type });
        playing.delete(event.sentence);
      }
      syncTurn();
      emitIfChanged();
    },

    typed() {
      if (pages.length === 0 || shownTyped) return;
      shownTyped = true;
      syncTurn();
      emitIfChanged();
    },

    ended(opts) {
      const defer = opts?.defer === true;
      const prevStream = streamEnded;
      const prevPlayback = playbackEnded;
      streamEnded = true;
      if (!defer) {
        playbackEnded = true;
        // Playback of this line is over; any unresolved sentence counts as unvoiced.
        playing.clear();
      }
      if (streamEnded === prevStream && playbackEnded === prevPlayback) return;
      syncTurn();
      emitIfChanged();
    },

    pointer(over) {
      if (pointerOver === over) return;
      pointerOver = over;
      if (over) {
        if (timerKind === "hold" && holdStartedAt !== null && holdRemainingMs !== null) {
          const elapsed = Math.max(0, scheduler.now() - holdStartedAt);
          holdRemainingMs = Math.max(0, holdRemainingMs - elapsed);
          clearTimer();
        }
        return;
      }
      syncTurn();
      emitIfChanged();
    },

    click() {
      if (pages.length === 0) return "none";
      if (!shownTyped) {
        shownTyped = true;
        syncTurn();
        emitIfChanged();
        return "complete";
      }
      const page = pages[shown];
      if (
        shown < pages.length - 1 &&
        page !== undefined &&
        isUnvoiced(page) &&
        playing.size === 0
      ) {
        turnTo(shown + 1);
        syncTurn();
        emitIfChanged();
        return "turn";
      }
      return "none";
    },

    state: readState,

    isScrollMode() {
      return scrollMode;
    },

    snapshot() {
      return {
        entries: entries.map((entry) => ({ ...entry })),
        pages: pages.map((page) => ({ ...page })),
        accumulatedRaw,
        shown,
        quoteClamped,
        scrollMode,
        streamEnded,
        playbackEnded,
        shownTyped,
        playback: [...playbackMap.entries()].map(([k, v]) => [k, { ...v }]),
        playing: [...playing],
      };
    },

    restore(snapshot) {
      resetHold();
      disposed = false;
      entries = snapshot.entries.map((entry) => ({ ...entry }));
      pages = snapshot.pages.map((page) => ({ ...page }));
      accumulatedRaw = snapshot.accumulatedRaw;
      shown = snapshot.shown;
      quoteClamped = snapshot.quoteClamped;
      scrollMode = snapshot.scrollMode;
      streamEnded = snapshot.streamEnded;
      playbackEnded = snapshot.playbackEnded;
      shownTyped = snapshot.shownTyped;
      playbackMap = new Map(snapshot.playback.map(([k, v]) => [k, { ...v }]));
      playing = new Set(snapshot.playing);
      syncTurn();
      emitIfChanged();
    },

    dispose() {
      disposed = true;
      resetHold();
    },
  };
}
