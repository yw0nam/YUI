/** The Ask window page's state: its pages, the shown one, and where its entrance stands; each write renders at once. */

import { flushSync } from "react-dom";
import type { AskWindowFrame } from "../../io/chat/tools/run/settings-request-frame";

export interface AskWindowState {
  /** The pages drawn, oldest first; they stay through the exit. */
  frames: AskWindowFrame[];
  /** Her name, the window's label. */
  name: string;
  /** The shown page's key. */
  shown: string | undefined;
  /** No cards have come yet. */
  hidden: boolean;
  /** The exit plays over the last cards. */
  leaving: boolean;
  /** The side of her the window sits on. */
  side: "left" | "right" | undefined;
  entered: boolean;
  /** The next class change draws without a transition. */
  instant: boolean;
}

export interface AskWindowStore {
  subscribe(cb: () => void): () => void;
  current(): AskWindowState;
  /** Shows these frames under `name`; none plays the exit with the last cards still drawn. */
  set(frames: AskWindowFrame[], name: string): void;
  /** Shows the page `step` away from the shown one; false when there is none. */
  go(step: number): boolean;
  /** Draws the entrance's start at once, lets `reflow` lay it out, then plays the entrance from `side`. */
  enter(side: "left" | "right", reflow: () => void): void;
  /** Drops the page to its entrance's start without a transition, as the window hides at once. */
  drop(): void;
}

/** A page's key: its kind and its id. */
export const keyOf = (frame: AskWindowFrame): string =>
  frame.type === "ask" ? `ask:${frame.ask.ask_id}` : `${frame.type}:${frame.request_id}`;

/** A page waiting for an answer: an Ask, or a request outside a phase. */
export const waiting = (frame: AskWindowFrame): boolean =>
  frame.type !== "plugin_request" || frame.phase === undefined;

/** The index of the shown page, or -1. */
export const shownIndex = (state: AskWindowState): number =>
  state.frames.findIndex((frame) => keyOf(frame) === state.shown);

export function createAskWindowStore(): AskWindowStore {
  let state: AskWindowState = {
    frames: [],
    name: "",
    shown: undefined,
    hidden: true,
    leaving: false,
    side: undefined,
    entered: false,
    instant: false,
  };
  const subscribers = new Set<() => void>();
  const write = (next: Partial<AskWindowState>): void => {
    state = { ...state, ...next };
    flushSync(() => {
      for (const cb of subscribers) cb();
    });
  };

  return {
    subscribe(cb) {
      subscribers.add(cb);
      return () => subscribers.delete(cb);
    },
    current: () => state,
    set(frames, name) {
      if (frames.length === 0) {
        write({ leaving: true, entered: false, instant: false });
        return;
      }
      const before = state.frames.map(keyOf);
      const at = shownIndex(state);
      const keys = frames.map(keyOf);
      let shown = state.shown;
      // A page that leaves gives way to the page after it, else the one before.
      if (shown === undefined || !keys.includes(shown)) {
        const survives = (key: string) => keys.includes(key);
        shown =
          before.slice(at + 1).find(survives) ??
          before.slice(0, Math.max(at, 0)).reverse().find(survives) ??
          keys[0];
      }
      write({
        frames: frames.map((frame) => (frame.type === "ask" ? frame : { ...frame, name })),
        name,
        shown,
        hidden: false,
        leaving: false,
      });
    },
    go(step) {
      const target = state.frames[shownIndex(state) + step];
      if (!target) return false;
      write({ shown: keyOf(target) });
      return true;
    },
    enter(side, reflow) {
      write({ side, instant: true, entered: false });
      reflow();
      write({ instant: false, entered: true });
    },
    drop() {
      write({ instant: true, entered: false });
    },
  };
}
