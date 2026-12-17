/** Cuts a reply's sentences into pages that fit the bubble's box and decides when the next page shows. */

import type { SentencePlayback } from "../../contract/types";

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

export interface BubblePagesSnapshot {
  readonly version: 1;
}

export interface BubblePages {
  add(text: string, sentence?: number): void;
  playback(event: SentencePlayback): void;
  typed(): void;
  ended(): void;
  pointer(over: boolean): void;
  click(): BubblePageClick;
  state(): BubblePageState;
  snapshot(): BubblePagesSnapshot;
  restore(snapshot: BubblePagesSnapshot): void;
  dispose(): void;
}

const EMPTY_STATE: BubblePageState = {
  page: -1,
  raw: "",
  quote: false,
  quoteClamped: false,
  hasMore: false,
  scroll: false,
  typed: false,
  allTyped: false,
};

export function createBubblePages(_options: BubblePagesOptions): BubblePages {
  return {
    add() {},
    playback() {},
    typed() {},
    ended() {},
    pointer() {},
    click: () => "" as unknown as BubblePageClick,
    state: () => EMPTY_STATE,
    snapshot: () => ({ version: 1 }),
    restore() {},
    dispose() {},
  };
}
