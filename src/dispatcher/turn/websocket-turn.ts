/**
 * websocket-turn — which WebSocket turns the user stopped, and which unsolicited turns a hold drops.
 *
 * A render never interrupts speech, so a frame arriving after the user cut the reply has to be
 * dropped on its turn id instead. The user's action stops everything outstanding: the turn being
 * heard and any whose answer is still on its way. Ids are short strings, the set is per session.
 * A turn the client did not open is dropped when a hold is active, and its first admission sample
 * sticks until the turn ends, so a hold that clears mid-turn cannot let the rest of it play.
 * A frame marked time-sensitive samples again: it passes the hold, and waits while she is away.
 *
 * The same events say when a turn stops running, so the call that sent it waits here: a render of
 * the turn keeps the wait alive and carries the hooks, and the turn's `turn_end` or a cut settles
 * it.
 */

import { BACKEND_EVENT_NAME, type UtteranceIdentity } from "../../contract";
import { createLogger } from "../../logger";

const log = createLogger("websocket-turn");

// The 200 most recent client turns a late render can still name; past it, each id set evicts its oldest.
const RECENT_TURN_IDENTITY_LIMIT = 200;

/** Adds an id to a set or map and evicts the oldest past the identity limit, so a turn whose end never comes cannot grow it further. */
function addTurnId<V = string>(store: Set<string> | Map<string, V>, id: string, value?: V): void {
  if (store instanceof Map) {
    if (store.has(id)) store.delete(id);
    store.set(id, (value ?? "") as V);
  } else {
    store.add(id);
  }
  if (store.size <= RECENT_TURN_IDENTITY_LIMIT) return;
  const oldest = store.keys().next().value;
  if (oldest !== undefined) store.delete(oldest);
}

/** Whether a frame or local-status tool call of a turn plays, is dropped, or waits for her return. */
export type WebSocketTurnAdmission = "play" | "cut" | "held" | "waits";

/** What becomes of a tool_status frame or local-status call: a hold never drops it, only a cut or her absence. */
export type WebSocketToolStatusAdmission = "play" | "cut" | "suspended";

/** Hooks a wait on a turn runs as its frames arrive. */
export interface TurnEndHooks {
  /** The turn's first render was accepted — the thinking bridge comes down here. */
  onFirstRender?: () => void;
  /** A frame of the turn arrived — the frame wait restarts on it. */
  onFrame?: () => void;
  /** The backend named the tool the turn is using. */
  onToolStatus?: (state: "running" | "done" | "failed", toolId: string) => void;
  /** The backend said the turn failed and sent its failure text. */
  onError?: (message: string) => void;
}

export interface WebSocketTurns {
  /** The client sent this turn on the socket. */
  opened(turnId: string, eventName: string): void;
  /** Whether the client opened this turn. */
  isOpened(turnId: string): boolean;
  identity(turnId: string): UtteranceIdentity;
  /** A render of this turn was accepted for playback. */
  rendered(turnId: string): void;
  /**
   * The user stopped the reply: everything outstanding is cut, and the ids it swept come back.
   * A user message or barge-in spares a tool-only unsolicited turn that was neither opened nor rendered.
   */
  cut(options?: { includeBackgroundTools?: boolean }): string[];
  /** Runs the listener inside cut(), once for each turn it sweeps. Returns the removal. */
  onCut(listener: (turnId: string) => void): () => void;
  /** Whether a frame belongs to a cut turn. */
  isCut(turnId: string): boolean;
  /** What becomes of a frame or local-status tool call; a time-sensitive one is never held, nor cut under an opened turn. */
  admit(turnId: string, timeSensitive?: boolean): WebSocketTurnAdmission;
  /** What becomes of a tool_status frame or local-status call; a hold leaves it playing and leaves admit()'s sample alone. */
  admitToolStatus(turnId: string): WebSocketToolStatusAdmission;
  /** Clears every sticky unsolicited hold decision on session reset, disconnect, or disposal. */
  clearHeld(): void;
  /** How many stopped ids the client remembers, for the line that reports a frame dropped on one. */
  cutCount(): number;
  /** The backend closed the turn: it leaves the live set; a stopped id stays stopped. */
  ended(turnId: string): void;
  /** A tool_status frame of this turn arrived; it counts as a frame of the turn. */
  toolStatus(turnId: string, state: "running" | "done" | "failed", toolId: string): void;
  /** An error frame of this turn arrived; it counts as a frame of the turn. */
  failed(turnId: string, message: string): void;
  /**
   * Resolves when the turn ends or is cut; its renders keep the wait open. One shot.
   * `onFrame` runs on every frame of the turn, `onFirstRender` only on the first one, both
   * before the frame's segments are read.
   */
  awaitTurnEnd(turnId: string, hooks?: TurnEndHooks): Promise<"ended" | "cut">;
  /** Stop waiting on this turn. The waiter is dropped unsettled, so the hooks never run. */
  abandon(turnId: string): void;
}

interface Waiter {
  resolve: (outcome: "ended" | "cut") => void;
  hooks: TurnEndHooks;
  rendered: boolean;
}

export function createWebSocketTurns(
  deps: {
    isHeld?: () => boolean;
    /** Whether she is away or the screen is locked. */
    isSuspended?: () => boolean;
  } = {},
): WebSocketTurns {
  const live = new Set<string>();
  // Turns a render of which played, so a user-message cut keeps them while sparing background tools.
  const renderedIds = new Set<string>();
  // Client event names survive turn_end because a late reply still plays.
  const eventNames = new Map<string, string>();
  const stopped = new Set<string>();
  // Turns the backend closed: a late tool status must not make one live again.
  const endedIds = new Set<string>();
  // Unsolicited turns whose first admission sample sticks until the turn ends.
  const sampled = new Map<string, "play" | "held" | "waits">();
  const waiting = new Map<string, Waiter>();
  const cutListeners = new Set<(turnId: string) => void>();

  function runHook(turnId: string, hook: (() => void) | undefined): void {
    if (!hook) return;
    try {
      hook();
    } catch (err) {
      log.warn("turn_hook_failed", { turn_id: turnId, error: String(err) });
    }
  }

  /** Takes the waiter out and resolves it; the continuation waits for a microtask. */
  function settle(turnId: string, outcome: "ended" | "cut"): void {
    const waiter = waiting.get(turnId);
    if (!waiter) return;
    waiting.delete(turnId);
    waiter.resolve(outcome);
  }

  return {
    opened(turnId, eventName) {
      addTurnId(eventNames, turnId, eventName);
      addTurnId(live, turnId);
    },
    isOpened: (turnId) => eventNames.has(turnId),
    identity(turnId) {
      return { turn_id: turnId, event_name: eventNames.get(turnId) ?? BACKEND_EVENT_NAME };
    },
    rendered(turnId) {
      addTurnId(live, turnId);
      addTurnId(renderedIds, turnId);
      const waiter = waiting.get(turnId);
      if (!waiter) return;
      runHook(turnId, waiter.hooks.onFrame);
      if (!waiter.rendered) {
        waiter.rendered = true;
        runHook(turnId, waiter.hooks.onFirstRender);
      }
    },
    cut(options) {
      const includeBackgroundTools = options?.includeBackgroundTools ?? true;
      // Snapshot first: the swept turns leave the live set, and nothing a resolution schedules
      // runs inside this loop.
      const swept = [...live].filter(
        (turnId) => includeBackgroundTools || eventNames.has(turnId) || renderedIds.has(turnId),
      );
      for (const turnId of swept) {
        live.delete(turnId);
        addTurnId(stopped, turnId);
        renderedIds.delete(turnId);
        sampled.delete(turnId);
        settle(turnId, "cut");
        for (const listener of cutListeners) runHook(turnId, () => listener(turnId));
      }
      return swept;
    },
    onCut(listener) {
      cutListeners.add(listener);
      return () => {
        cutListeners.delete(listener);
      };
    },
    isCut(turnId) {
      return stopped.has(turnId);
    },
    admit(turnId, timeSensitive = false) {
      const opened = eventNames.has(turnId);
      if (stopped.has(turnId) && !(opened && timeSensitive)) return "cut";
      const passing = deps.isSuspended?.() ? "waits" : "play";
      if (opened) return timeSensitive ? passing : "play";
      const existing = sampled.get(turnId);
      let admission = existing ?? (deps.isHeld?.() ? "held" : "play");
      // What waited plays once she is back, the rest of its turn too.
      if (timeSensitive || existing === "waits") admission = passing;
      addTurnId(sampled, turnId, admission);
      return admission;
    },
    admitToolStatus(turnId) {
      if (stopped.has(turnId)) return "cut";
      return deps.isSuspended?.() ? "suspended" : "play";
    },
    clearHeld() {
      sampled.clear();
    },
    cutCount() {
      return stopped.size;
    },
    ended(turnId) {
      live.delete(turnId);
      renderedIds.delete(turnId);
      addTurnId(endedIds, turnId);
      sampled.delete(turnId);
      const waiter = waiting.get(turnId);
      if (!waiter) return;
      runHook(turnId, waiter.hooks.onFrame);
      settle(turnId, "ended");
    },
    toolStatus(turnId, state, toolId) {
      // A turn whose only sign of life is a tool state is still one the user can stop, unless it ended.
      if (!endedIds.has(turnId)) addTurnId(live, turnId);
      const waiter = waiting.get(turnId);
      if (!waiter) return;
      runHook(turnId, waiter.hooks.onFrame);
      runHook(turnId, () => waiter.hooks.onToolStatus?.(state, toolId));
    },
    failed(turnId, message) {
      const waiter = waiting.get(turnId);
      if (!waiter) return;
      runHook(turnId, waiter.hooks.onFrame);
      runHook(turnId, () => waiter.hooks.onError?.(message));
    },
    awaitTurnEnd(turnId, hooks = {}) {
      return new Promise((resolve) => waiting.set(turnId, { resolve, hooks, rendered: false }));
    },
    abandon(turnId) {
      waiting.delete(turnId);
    },
  };
}
