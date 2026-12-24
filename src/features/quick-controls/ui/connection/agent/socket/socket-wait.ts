/**
 * A socket agent's wait: Connect starts an attempt, which this attempt's `ready` completes once;
 * a minute without one slows the line. Which `ready` counts is the attempt's address, and, where only
 * the key changed, one that follows a non-ready state.
 */

import { useEffect, useReducer, useState } from "react";
import { isWebSocketApi } from "../../../../../../contract";
import type { WebSocketClientState } from "../../../../../../io/chat/websocket/websocket-client";
import type { ChatReading } from "../../chat-connection";
import type { WebSocketClientPanelPort } from "../../websocket-client-port";

// How long the line pulses before it says what to check.
const SLOW_MS = 60_000;

type WaitLine = "waiting" | "slow" | "refused";

/** What a write changes: nothing, the key on the address in use, or the address. */
type SocketChange = "none" | "key" | "address";

/** What connecting `chat` to WebSocket on `url` with `key` would change. */
export function socketChange(chat: ChatReading, url: string, key: string): SocketChange {
  if (chat.url !== url) return "address";
  return isWebSocketApi(chat.api) && chat.key === key ? "none" : "key";
}

export interface SocketWait {
  /** Connect is about to write `change` on `url`: an unchanged write on a ready socket closes row 1, on any other it reopens the socket. */
  begin(url: string, change: SocketChange): void;
  /** Another connect replaced the connection: the attempt ends with nothing reported. */
  cancel(): void;
  /** A wait the page shows that no attempt started: the minute runs. */
  watch(): void;
  /** A state the socket reported. */
  observe(state: WebSocketClientState): void;
  /** An attempt is waiting: no ready counts as connected until it completes. */
  pending(): boolean;
  /** The line under the key row; null while the socket is ready on `url` with no attempt running. */
  line(state: WebSocketClientState | undefined, url: string): WaitLine | null;
  /** Try again: the socket opens now, and the minute starts again. */
  retry(): void;
  dispose(): void;
}

function createSocketWait(deps: {
  getState(): WebSocketClientState;
  reconnectNow(): void;
  onChange(): void;
  onConnected(): void;
  /** Connect changed nothing and the socket is already ready on that address. */
  onUnchanged(): void;
}): SocketWait {
  let attempt: {
    url: string;
    change: SocketChange;
    sawNonReady: boolean;
    last: WebSocketClientState | null;
  } | null = null;
  let slow = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function stopTimer(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }
  function startTimer(): void {
    stopTimer();
    slow = false;
    timer = setTimeout(() => {
      timer = null;
      slow = true;
      deps.onChange();
    }, SLOW_MS);
  }
  const accepts = (state: WebSocketClientState): boolean =>
    attempt !== null &&
    state.kind === "ready" &&
    state.base_url === attempt.url &&
    (attempt.change !== "key" || attempt.sawNonReady);
  function complete(): void {
    attempt = null;
    stopTimer();
    slow = false;
    deps.onConnected();
  }

  return {
    begin(url, change): void {
      attempt = { url, change, sawNonReady: false, last: null };
      if (change === "none" && accepts(deps.getState())) {
        attempt = null;
        stopTimer();
        deps.onUnchanged();
      } else {
        startTimer();
        if (change === "none") deps.reconnectNow();
      }
      deps.onChange();
    },
    cancel(): void {
      attempt = null;
      stopTimer();
      slow = false;
    },
    watch(): void {
      if (attempt === null && timer === null && !slow) startTimer();
    },
    observe(state): void {
      if (attempt) {
        attempt.last = state;
        if (state.kind !== "ready") attempt.sawNonReady = true;
        else if (accepts(state)) complete();
      }
      deps.onChange();
    },
    pending: () => attempt !== null,
    line(state, url): WaitLine | null {
      if (!attempt && state?.kind === "ready" && state.base_url === url) return null;
      // After a write that changed something, the state at the write is the old socket's.
      const seen = attempt && attempt.change !== "none" ? attempt.last : state;
      if (seen?.kind === "failed" && seen.code === 4401) return "refused";
      return slow ? "slow" : "waiting";
    },
    retry(): void {
      deps.reconnectNow();
      startTimer();
      deps.onChange();
    },
    dispose: stopTimer,
  };
}

/** The connect card's wait over the panel's WebSocket port; null where the panel has none. */
export function useSocketWait(
  port: WebSocketClientPanelPort | undefined,
  on: { connected: () => void; unchanged: () => void },
): SocketWait | null {
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const [wait] = useState(() =>
    port
      ? createSocketWait({
          getState: () => port.getState(),
          reconnectNow: () => port.reconnectNow(),
          onChange: changed,
          onConnected: on.connected,
          onUnchanged: on.unchanged,
        })
      : null,
  );
  useEffect(() => {
    if (!port || !wait) return;
    const off = port.onState(wait.observe);
    return () => {
      off();
      wait.dispose();
    };
  }, [port, wait]);
  return wait;
}
