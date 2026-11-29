/**
 * A socket agent's wait: Copy prompt starts an attempt, which this attempt's `ready` completes once;
 * a minute without one slows the line. Which `ready` counts is the attempt's address, and, where only
 * the key changed, one that follows a non-ready state.
 */

import { useEffect, useReducer, useState } from "react";
import type { PushSocketState } from "../../../../../io/chat/push/push-socket";
import type { AgentDeps } from "../agent-deps";
import type { SocketChange } from "./socket-connection";

// How long the line pulses before it says what to check.
const SLOW_MS = 60_000;

type WaitLine = "waiting" | "slow" | "refused";

export interface SocketWait {
  /** Copy prompt wrote the connection on `url`; states count from here, and a changed key asks for a non-ready one before a ready counts. */
  begin(url: string, change: SocketChange): void;
  /** The copy answered: a write that changed nothing on a ready socket closes row 1 once the clipboard took the prompt. */
  copied(ok: boolean): void;
  /** Another connect replaced the connection: the attempt ends with nothing reported. */
  cancel(): void;
  /** A wait the page shows that no attempt started: the minute runs. */
  watch(): void;
  /** A state the socket reported. */
  observe(state: PushSocketState): void;
  /** An attempt is waiting: no ready counts as connected until it completes. */
  pending(): boolean;
  /** The line under the prompt row; null while the socket is ready on `url` with no attempt running. */
  line(state: PushSocketState | undefined, url: string): WaitLine | null;
  /** Try again and Reconnect: the socket opens now, and the minute starts again. */
  retry(): void;
  dispose(): void;
}

function createSocketWait(deps: {
  getState(): PushSocketState;
  reconnectNow(): void;
  onChange(): void;
  onConnected(): void;
  /** Copy prompt changed nothing and the socket is already ready on that address. */
  onUnchanged(): void;
}): SocketWait {
  let attempt: {
    url: string;
    change: SocketChange;
    sawNonReady: boolean;
    last: PushSocketState | null;
  } | null = null;
  let slow = false;
  // The last write changed nothing and found the socket ready: row 1 closes when the copy succeeds.
  let unchanged = false;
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
  const accepts = (state: PushSocketState): boolean =>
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
      unchanged = change === "none" && accepts(deps.getState());
      if (unchanged) {
        attempt = null;
        stopTimer();
      } else startTimer();
      deps.onChange();
    },
    copied(ok): void {
      // A refused copy keeps row 1, where the prompt shows as text.
      if (unchanged && ok) deps.onUnchanged();
      unchanged = false;
    },
    cancel(): void {
      attempt = null;
      unchanged = false;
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

/** The page's wait over the panel's push port; null where the panel has none. */
export function useSocketWait(
  port: AgentDeps["pushSocket"],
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
