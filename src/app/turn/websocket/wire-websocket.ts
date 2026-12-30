/** WebSocket client frames into turns, the stop button, and the WebSocket mode chip. */
import { type EndpointsConfig, isWebSocketApi, type Usage } from "../../../contract";
import { createRenderTurn } from "../../../dispatcher/turn/render-turn";
import type { TurnFeed } from "../../../dispatcher/turn/turn-feed";
import type { TurnOutput } from "../../../dispatcher/turn/turn-output";
import type { WebSocketTurns } from "../../../dispatcher/turn/websocket-turn";
import type { EffectiveHold } from "../../../features/step-aside";
import type { DelegationHistory } from "../../../io/bridge/delegations/delegation-history";
import type { DelegationsStore } from "../../../io/bridge/delegations/delegations-store";
import type { ChatHistoryEntry } from "../../../io/chat/conversation/chat-history-store";
import type { RenderRecord } from "../../../io/chat/record/turn-record-log";
import type { ClientToolRegistry } from "../../../io/chat/tools/client-tools";
import { executeClientTool } from "../../../io/chat/tools/execute";
import { createWebSocketToolCalls } from "../../../io/chat/websocket/tool-calls";
import type {
  WebSocketClient,
  WebSocketClientState,
} from "../../../io/chat/websocket/websocket-client";
import type {
  DelegationItem,
  ErrorFrame,
  ReasoningFrame,
  RenderFrame,
  SpeechFrame,
  ToolCallFrame,
  ToolResultFrame,
  ToolStatusFrame,
  TurnEndFrame,
} from "../../../io/chat/websocket/websocket-frames";
import type { Logger } from "../../../logger";

/**
 * Routes an open WebSocket client into the client: a `render` frame plays as a turn and closes the
 * live reasoning cycle, a `speech` frame plays into the utterance its turn's `render` closes, a
 * `reasoning` frame appends to the cycle, a `tool_status` frame names the tool to the turn's own
 * waiter and, unless the client shows that tool's status from its own run, to the chip, a
 * `tool_call` runs with a signal that its turn's cut, the socket leaving `ready`, a reset, or
 * disposal aborts, an `error` frame hands its text to the turn's waiter, a `turn_end` frame's
 * usage feeds the session readout, and a `delegations` frame replaces the tracked list. The socket
 * is created and connected by the host, which owns its lifetime.
 */
export function wireWebSocketTransport(deps: {
  socket: {
    onRender(cb: (frame: RenderFrame) => void): () => void;
    onSpeech(cb: (frame: SpeechFrame) => void): () => void;
    onTurnEnd(cb: (frame: TurnEndFrame) => void): () => void;
    onToolStatus(cb: (frame: ToolStatusFrame) => void): () => void;
    onError(cb: (frame: ErrorFrame) => void): () => void;
    onReset(cb: () => void): () => void;
    onToolCall(cb: (frame: ToolCallFrame) => void): () => void;
    onDelegations(cb: (items: DelegationItem[]) => void): () => void;
    onReasoning(cb: (frame: ReasoningFrame) => void): () => void;
    onState(cb: (state: WebSocketClientState) => void): () => void;
    sendToolResult(frame: ToolResultFrame): boolean;
    getMaxTurnBytes(): number | undefined;
  };
  /** The tools the client declared on this connection; a call for any other name is refused. */
  tools: ClientToolRegistry;
  turnOutput: TurnOutput;
  /** Which WebSocket turns the user stopped — a frame of one of them never plays. */
  webSocketTurns: WebSocketTurns;
  delegations: DelegationsStore;
  /** The persisted list every `delegations` frame folds into. */
  delegationHistory: Pick<DelegationHistory, "merge">;
  /** The shared tool-status/reasoning consumer — the socket feeds it under WebSocket owners. */
  turnFeed: TurnFeed;
  appendTurnRecord: (record: RenderRecord) => void;
  /** Conversation transcript — the reply half of a WebSocket turn lands here. */
  appendTranscript: (entry: ChatHistoryEntry) => void;
  /** The preset a turn's reply was addressed to, recorded on its transcript entry. */
  addressedTo?: (turnId: string) => string | undefined;
  /** Per-turn signal records — the reply's landing fills what the turn said. */
  signalHistory?: { setSaid(turnId: string, text: string): void };
  /** Speech-gate sink keyed by the dispatcher's turn id; a backend-minted id names no such turn. */
  reportSpokeText: (turnId: number, spoke: boolean) => void;
  /** Whether she is away or the screen is locked; a reminder that waited plays when that ends. */
  hold: Pick<EffectiveHold, "suspended" | "subscribe">;
  /** The shared usage consumer — a `turn_end` frame's usage reaches it as a request's does. */
  onUsage: (usage: Usage) => void;
  log: Logger;
}): () => void {
  // Local-status calls currently running, so a cut or lost connection retires their owner too.
  const activeCallTurns = new Map<string, string>();

  /** Whether a frame of this turn plays; one of a cut, held or waiting turn is logged and dropped. */
  function admitFrame(event: string, turnId: string, extra?: Record<string, unknown>): boolean {
    const admission = deps.webSocketTurns.admit(turnId);
    if (admission === "play") return true;
    deps.log.debug(
      event,
      admission === "cut"
        ? {
            turn_id: turnId,
            ...extra,
            dropped: "cut_turn",
            stopped_count: deps.webSocketTurns.cutCount(),
          }
        : { turn_id: turnId, ...extra, dropped: admission },
    );
    return false;
  }

  /** Logs a tool_status frame dropped for a cut or suspended turn. */
  function logDroppedToolStatus(
    admission: "cut" | "suspended",
    turnId: string,
    extra?: Record<string, unknown>,
  ): void {
    deps.log.debug(
      "websocket.tool_status",
      admission === "cut"
        ? {
            turn_id: turnId,
            ...extra,
            dropped: "cut_turn",
            stopped_count: deps.webSocketTurns.cutCount(),
          }
        : { turn_id: turnId, ...extra, dropped: "suspended" },
    );
  }

  const renderTurn = createRenderTurn({
    turnOutput: deps.turnOutput,
    webSocketTurns: deps.webSocketTurns,
    appendTurnRecord: deps.appendTurnRecord,
    appendTranscript: deps.appendTranscript,
    addressedTo: deps.addressedTo,
    signalHistory: deps.signalHistory,
    reportSpokeText: (turnId, spoke) => {
      // Only the id the client sent, `String(turn.id)`, names a ledger turn.
      const id = Number(turnId);
      if (String(id) === turnId) deps.reportSpokeText(id, spoke);
    },
  });
  const toolCalls = createWebSocketToolCalls({
    tools: deps.tools,
    isTurnStopped: (turnId) => deps.webSocketTurns.isCut(turnId),
    shouldReportStatus: (turnId) =>
      turnId !== "" && deps.webSocketTurns.admitToolStatus(turnId) === "play",
    send: (frame) => deps.socket.sendToolResult(frame),
    execute: executeClientTool,
    getMaxTurnBytes: deps.socket.getMaxTurnBytes,
    onStatus: (callId, state, toolId, turnId, panel) => {
      if (state === "running") activeCallTurns.set(callId, turnId);
      else activeCallTurns.delete(callId);
      deps.turnFeed.toolStatus(`websocket:call:${callId}`, state, toolId, {
        id: callId,
        panel,
        turn: `websocket:turn:${turnId}`,
      });
    },
    log: deps.log,
  });
  const unsubscribes = [
    deps.socket.onToolCall((frame) => toolCalls.handle(frame)),
    deps.socket.onRender((frame) => {
      // A dropped frame puts no reply in the message window, so its reasoning has nothing to sit
      // under: the cycle it was writing is abandoned, an earlier finished text is left alone, and
      // a held turn's running tool stays up until its turn ends.
      const outcome = renderTurn.render(frame);
      if (outcome === "replied")
        deps.turnFeed.replied(`websocket:turn:${frame.turn_id}`, frame.reasoning);
      else if (outcome === "dropped")
        deps.turnFeed.abandonReasoning(`websocket:turn:${frame.turn_id}`);
    }),
    deps.hold.subscribe(() => {
      if (!deps.hold.suspended()) renderTurn.releaseWaiting();
    }),
    deps.socket.onSpeech((frame) => renderTurn.stream(frame)),
    deps.socket.onTurnEnd((frame) => {
      renderTurn.close(frame.turn_id);
      // The frame the running state was waiting for: the turn is forgotten, whatever it held.
      deps.webSocketTurns.ended(frame.turn_id);
      deps.log.info("websocket.turn_end", { turn_id: frame.turn_id });
      if (frame.usage) deps.onUsage(frame.usage);
      deps.turnFeed.ended(`websocket:turn:${frame.turn_id}`);
    }),
    deps.socket.onToolStatus((frame) => {
      // A cut or suspended turn's frames never light the chip, though an opened turn's frame wait
      // still resets while she is away.
      const admission = deps.webSocketTurns.admitToolStatus(frame.turn_id);
      if (admission !== "play") {
        logDroppedToolStatus(admission, frame.turn_id, { tool_id: frame.tool_id });
        if (admission === "suspended" && deps.webSocketTurns.isOpened(frame.turn_id))
          deps.webSocketTurns.toolStatus(frame.turn_id, frame.state, frame.tool_id);
        return;
      }
      // Latest wins: the chip is a single slot. A tool the client runs and shows itself keeps the
      // chip on that run; its frame still counts for the turn's frame wait.
      const tool = deps.tools.get(frame.tool_id);
      if (!tool?.localStatus)
        deps.turnFeed.toolStatus(`websocket:turn:${frame.turn_id}`, frame.state, frame.tool_id, {
          id: frame.call_id,
          panel: tool?.panel ?? frame.kind,
        });
      deps.webSocketTurns.toolStatus(frame.turn_id, frame.state, frame.tool_id);
      deps.log.debug("websocket.tool_status", {
        turn_id: frame.turn_id,
        state: frame.state,
        tool_id: frame.tool_id,
        ...(frame.call_id !== undefined ? { call_id: frame.call_id } : {}),
        ...(frame.kind !== undefined ? { kind: frame.kind } : {}),
      });
    }),
    deps.socket.onError((frame) => {
      // A cut or held turn's frames never play, so its failure never shows.
      if (!admitFrame("websocket.error", frame.turn_id)) return;
      deps.webSocketTurns.failed(frame.turn_id, frame.message);
      deps.log.info("websocket.error", { turn_id: frame.turn_id, message: frame.message });
    }),
    deps.webSocketTurns.onCut((turnId) => {
      renderTurn.drop(turnId);
      toolCalls.abort([turnId]);
      for (const [callId, ownerTurn] of activeCallTurns) {
        if (ownerTurn === turnId) {
          activeCallTurns.delete(callId);
          deps.turnFeed.ended(`websocket:call:${callId}`);
        }
      }
      deps.turnFeed.ended(`websocket:turn:${turnId}`);
    }),
    deps.socket.onReset(() => {
      deps.turnFeed.sourceLost("websocket");
      deps.webSocketTurns.clearHeld();
      activeCallTurns.clear();
      toolCalls.abort();
    }),
    deps.socket.onDelegations((items) => {
      // The history reaches storage before the live list's bridge emit tells the settings window to reload.
      deps.delegationHistory.merge(items);
      deps.delegations.replace(items);
      const running = items.filter((item) => item.state === "running").length;
      deps.log.info("delegations", { total: items.length, running });
    }),
    deps.socket.onReasoning((frame) => {
      // A cut or held turn's frames never play, so its reasoning never shows.
      if (!admitFrame("websocket.reasoning", frame.turn_id)) return;
      deps.turnFeed.reasoning(`websocket:turn:${frame.turn_id}`, frame.delta);
    }),
    deps.socket.onState((state) => {
      if (state.kind === "ready") return;
      // Whatever the socket still held — a live cycle, a running tool — dies with the connection.
      deps.turnFeed.sourceLost("websocket");
      renderTurn.close();
      deps.webSocketTurns.clearHeld();
      activeCallTurns.clear();
      toolCalls.abort();
    }),
  ];
  return () => {
    for (const off of unsubscribes) off();
    deps.webSocketTurns.clearHeld();
    activeCallTurns.clear();
    toolCalls.abort();
    deps.turnFeed.sourceLost("websocket");
    renderTurn.dispose();
  };
}

/**
 * The stop button: ends the turns outstanding on the chat and tells the backend which ones went,
 * so the ones it still runs for the user stop with them. A typed or spoken turn and a barge-in
 * reach the backend as `turn` frames instead — except that while the unified chat window shows, a
 * barge-in also follows that window's stop — and a session reset sends `reset`.
 */
export function wireStopButton(deps: {
  onStop(cb: () => void): void;
  stopTurn: () => string[];
  socket: Pick<WebSocketClient, "sendStop"> | undefined;
  log: Logger;
}): void {
  deps.onStop(() => {
    const turnIds = deps.stopTurn();
    if (turnIds.length > 0 && deps.socket?.sendStop(turnIds)) {
      deps.log.info("websocket.stop", { count: turnIds.length });
    }
  });
}

/**
 * Keeps the WebSocket client and the delegation chip on whatever the chat settings now say. The socket
 * opens once the protocol is websocket and an endpoint is set, closes when the protocol changes, and
 * reopens on an endpoint or key edit so the next attempt reads the new value — every other
 * endpoint setting applies live too. While suspended (page hidden) the socket stays down: an edit
 * asks for nothing, and resuming opens on the target as it then stands. The chip is mounted for
 * WebSocket mode regardless of the endpoint and follows the mode only — it survives suspension.
 */
export function wireWebSocketMode(deps: {
  socket: Pick<WebSocketClient, "connect" | "disconnect">;
  chip: { create(): void; dispose(): void };
  /** Effective endpoints, read at call time. */
  getEndpoints: () => Pick<EndpointsConfig, "chat_api" | "chat_base_url">;
  endpointsSettings: { subscribe(cb: () => void): () => void };
  chatKeySettings: { subscribe(cb: () => void): () => void };
  /** The page-hidden port; without it the socket never suspends. */
  suspended?: { get(): boolean; subscribe(cb: () => void): () => void };
}): () => void {
  // The endpoint the socket is currently on, or null while it is meant to be down.
  let openOn: string | null = null;
  let chipOpen = false;

  /** Where the socket belongs now, or null when WebSocket mode is off, unconfigured, or suspended. */
  function target(): string | null {
    const endpoints = deps.getEndpoints();
    if (!isWebSocketApi(endpoints.chat_api)) return null;
    if (deps.suspended?.get()) return null;
    return deps.getEndpoints().chat_base_url.trim() || null;
  }

  function apply(reopen: boolean): void {
    const webSocketMode = isWebSocketApi(deps.getEndpoints().chat_api);
    if (webSocketMode && !chipOpen) {
      deps.chip.create();
      chipOpen = true;
    } else if (!webSocketMode && chipOpen) {
      deps.chip.dispose();
      chipOpen = false;
    }

    const next = target();
    if (next === null) {
      if (openOn !== null) deps.socket.disconnect();
      openOn = null;
      return;
    }
    if (openOn === next && !reopen) return;
    if (openOn !== null) deps.socket.disconnect();
    deps.socket.connect();
    openOn = next;
  }

  apply(false);
  const unsubscribes = [
    deps.endpointsSettings.subscribe(() => apply(false)),
    // The key is not part of the target, so an edit to it asks for the reopen explicitly.
    deps.chatKeySettings.subscribe(() => apply(true)),
    ...(deps.suspended ? [deps.suspended.subscribe(() => apply(false))] : []),
  ];
  return () => {
    for (const off of unsubscribes) off();
    if (chipOpen) {
      deps.chip.dispose();
      chipOpen = false;
    }
  };
}
