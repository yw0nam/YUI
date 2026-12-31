/**
 * Turn — owns turn identity and the single definition of "over".
 *
 * A ledger, not an authority: it records begin/settle/audio-owed and answers
 * isOver(); it drives nothing.
 */

import type { BusEnvelope } from "../core/event-bus";

export interface Turn {
  readonly id: number;
  readonly trigger: BusEnvelope;
}

export interface TurnLog {
  /** Dispatcher admits a trigger for a backend round trip. Retires any previous turn. */
  begin(trigger: BusEnvelope): Turn;
  /** Dispatcher reports the call half finished. Ignored when `id` is not the current turn. */
  settle(id: number): void;
  /** speech-playback reports whether audio is still owed. Always describes the current turn. */
  setAudioOwed(owed: boolean): void;
  /** The reply settler, stream-attempt or render-turn reports the speech gate: the backend returned non-empty speech text.
   * Ignored when `id` is not the current turn. Reset by begin(). */
  setSpokeText(id: number, spoke: boolean): void;
  /** The most recent turn, settled or not. Null only before the first `begin`. */
  current(): Turn | null;
  /** Audio was owed at some point during the current turn. Reset by begin(). */
  didOweAudio(): boolean;
  /** The current turn returned speech text, independent of whether it was voiced. */
  didSpeakText(): boolean;
  /** THE definition of over: settled AND no audio owed. True before the first turn. */
  isOver(): boolean;
  /** Fires only at the over⟷live boundary. Returns an unsubscribe fn.
   * Subscribers must not mutate the ledger synchronously — later subscribers in the same flip see a stale value otherwise. */
  subscribe(cb: (over: boolean) => void): () => void;
}

export function createTurnLog(): TurnLog {
  let current: Turn | null = null;
  let settled = false;
  let audioOwed = false;
  let owedAudioEver = false;
  let spokeText = false;
  // Wall-clock seed: the backend outlives the app, so a restart's ids must not repeat the last
  // session's — it echoes a turn id back on a render long after the log that issued it is gone.
  let nextId = Date.now();
  const subscribers = new Set<(over: boolean) => void>();

  function isOver(): boolean {
    return current === null || (settled && !audioOwed);
  }

  /** Single path for state mutation: caller mutates first, then calls this to notify on a flip. */
  function notifyIfFlipped(wasOver: boolean): void {
    const isOverNow = isOver();
    if (isOverNow === wasOver) return;
    for (const cb of subscribers) cb(isOverNow);
  }

  return {
    begin(trigger) {
      const wasOver = isOver();
      const turn: Turn = { id: nextId++, trigger };
      current = turn;
      settled = false;
      audioOwed = false;
      owedAudioEver = false;
      spokeText = false;
      notifyIfFlipped(wasOver);
      return turn;
    },
    settle(id) {
      if (current?.id !== id) return;
      const wasOver = isOver();
      settled = true;
      notifyIfFlipped(wasOver);
    },
    setAudioOwed(owed) {
      if (current === null) return;
      const wasOver = isOver();
      audioOwed = owed;
      if (owed) owedAudioEver = true;
      notifyIfFlipped(wasOver);
    },
    setSpokeText(id, spoke) {
      if (current?.id !== id) return;
      spokeText = spoke;
    },
    current() {
      return current;
    },
    didOweAudio() {
      return owedAudioEver;
    },
    didSpeakText() {
      return spokeText;
    },
    isOver,
    subscribe(cb) {
      subscribers.add(cb);
      return () => {
        subscribers.delete(cb);
      };
    },
  };
}
