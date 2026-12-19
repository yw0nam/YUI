/**
 * websocket-client — the single WebSocket `chat_api: "websocket"` runs on.
 *
 * Turns go out on it and finished replies arrive on it, so a reply can arrive without a request.
 * The frames, the limits and the reconnect schedule are defined in docs/reference/websocket-transport.md.
 * The socket renders no judgment: it validates shape and hands every frame to its subscribers.
 */

import { joinUrl } from "../../../config/server-url";
import { TOOL_KINDS, type VoiceSchema } from "../../../contract";
import { createLogger, type Logger } from "../../../logger";
import type { ClientToolDefinition } from "../tools/client-tools";
import type { ExpressVocabulary } from "../vocabulary/express-vocabulary";
import type { MotionHold } from "../vocabulary/motion-hold";
import {
  type AnswerFrame,
  type AskFrame,
  askFrameFault,
  type BackendCommand,
  type CommandFrame,
  type CommandReplyFrame,
  commandReplyFault,
  commandsFault,
  type DelegationItem,
  type ErrorFrame,
  type PlaybackFrame,
  type ReadyFrame,
  type ReasoningFrame,
  type RenderFrame,
  renderFrameFault,
  type SpeechFrame,
  speechFrameFault,
  type ToolCallFrame,
  type ToolResultFrame,
  type ToolStatusFrame,
  type TurnEndFrame,
  toolCallFrameFault,
  usageReadable,
  type WebSocketTurnFrame,
} from "./websocket-frames";

const baseLog = createLogger("websocket-client");

/** The frame types read beyond the base set, as `hello.accepts` names them. */
const ACCEPTED_FRAMES: readonly string[] = ["error", "ask", "ask_end", "command_reply"];

/** Text frame size cap, either direction. */
export const WEBSOCKET_FRAME_MAX_BYTES = 256 * 1024;

const READY_WAIT_MS = 10_000;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
/** Close code the backend uses for a rejected key. */
const AUTH_CLOSE_CODE = 4401;
const NORMAL_CLOSE_CODE = 1000;
/** Stands in for a close code when the attempt failed before a socket existed. */
const OPEN_FAILED_CODE = 0;

/** What the client can render right now, in the shape the backend receives. */
export interface WebSocketVocabulary {
  emotion_ids: string[];
  motion_ids: string[];
  /** "sitting" or "peeking" while the body holds a pose that drops motion_id; null when free. */
  motion_hold: MotionHold | null;
  /** The active provider and model's voice schema; null when they take no direction. */
  voice_schema: VoiceSchema | null;
  /** The schema's id, echoed back with a cue's voice; null with the schema. */
  voice_spec_id: string | null;
}

export type WebSocketClientState =
  | { kind: "disconnected" }
  | { kind: "connecting" }
  /** `base_url` is the chat address the socket opened on. */
  | { kind: "ready"; chat_id: string; base_url: string; backend_version?: string }
  | { kind: "reconnecting"; delay_ms: number }
  | { kind: "failed"; code: number };

export interface WebSocketClientDeps {
  /** Chat endpoint base, read on every attempt; the socket URL is this with `/ws` and a ws scheme. */
  chatBaseUrl: () => string;
  /** The conversation id the backend keeps state under. */
  chatId: () => string;
  /** Chat API key, resolved on every connection attempt so a key edit lands on the next one. */
  getKey: () => Promise<string | undefined>;
  /** The renderable vocabulary as it stands now. */
  vocabulary: () => WebSocketVocabulary;
  /** The tools the client declares on this connection; sent in `hello` as `tools` when non-empty. */
  tools: () => ClientToolDefinition[];
  /** The app's release, sent in `hello`. */
  version: () => string;
  WebSocketImpl?: typeof WebSocket;
  logger?: Logger;
}

export interface WebSocketClient {
  connect(): void;
  /** Close and stay closed. A later connect() opens again with the settings as they stand then. */
  disconnect(): void;
  /** Drop any pending backoff wait and open now, with the key as it stands. */
  reconnectNow(): void;
  dispose(): void;
  /** True when the frame went out; false when the socket is not ready or the frame is too large. */
  sendTurn(turn: WebSocketTurnFrame): boolean;
  /** The byte room the stated turn size leaves for the images; undefined with no stated size. */
  imageRoom(turn: WebSocketTurnFrame): number | undefined;
  /** The turn frame's wire size, and the cap `sendTurn` holds it to. */
  turnSize(turn: WebSocketTurnFrame): { bytes: number; cap: number };
  sendReset(): boolean;
  /** Runs the callback each time a reset frame goes out. */
  onReset(cb: () => void): () => void;
  sendStop(turnIds: string[]): boolean;
  /** True when the frame went out; false when the socket is not ready or the frame is too large. */
  sendToolResult(frame: ToolResultFrame): boolean;
  getMaxTurnBytes(): number | undefined;
  sendPlayback(frame: PlaybackFrame): boolean;
  /** Sends the current vocabulary when it differs from the one the backend last received. */
  sendVocabulary(): void;
  /** Sends the declared tools when they differ from the ones the backend last received. */
  sendTools(): void;
  onRender(cb: (frame: RenderFrame) => void): () => void;
  onSpeech(cb: (frame: SpeechFrame) => void): () => void;
  onTurnEnd(cb: (frame: TurnEndFrame) => void): () => void;
  onToolStatus(cb: (frame: ToolStatusFrame) => void): () => void;
  onError(cb: (frame: ErrorFrame) => void): () => void;
  onToolCall(cb: (frame: ToolCallFrame) => void): () => void;
  /** An open Ask (1–4 questions); each question's `choices` is `[]` when the frame had none. */
  onAsk(cb: (frame: AskFrame) => void): () => void;
  onAskEnd(cb: (askId: string) => void): () => void;
  /** True when the frame went out; false when the socket is not ready. */
  sendAnswer(frame: AnswerFrame): boolean;
  onDelegations(cb: (items: DelegationItem[]) => void): () => void;
  onReasoning(cb: (frame: ReasoningFrame) => void): () => void;
  onState(cb: (state: WebSocketClientState) => void): () => void;
  getState(): WebSocketClientState;
  getCommands(): BackendCommand[];
  onCommands(cb: (commands: BackendCommand[]) => void): () => void;
  sendCommand(frame: CommandFrame): boolean;
  onCommandReply(cb: (frame: CommandReplyFrame) => void): () => void;
}

/** `<chat_base_url>/ws` over ws/wss. */
export function webSocketClientUrl(chatBaseUrl: string): string {
  return joinUrl(chatBaseUrl, "ws").replace(/^http/, "ws");
}

/** The published renderable vocabulary in the shape the backend receives. */
export function webSocketVocabularyOf(
  published: ExpressVocabulary | undefined,
): WebSocketVocabulary {
  return {
    emotion_ids: published?.emotionIds ?? [],
    motion_ids: published?.motionIds ?? [],
    motion_hold: published?.motionHold ?? null,
    voice_schema: published?.voice?.schema ?? null,
    voice_spec_id: published?.voice?.id ?? null,
  };
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function createWebSocketClient(deps: WebSocketClientDeps): WebSocketClient {
  const log = deps.logger ?? baseLog;
  const WS = deps.WebSocketImpl ?? globalThis.WebSocket;

  const renderSubs = new Set<(frame: RenderFrame) => void>();
  const speechSubs = new Set<(frame: SpeechFrame) => void>();
  const turnEndSubs = new Set<(frame: TurnEndFrame) => void>();
  const toolStatusSubs = new Set<(frame: ToolStatusFrame) => void>();
  const errorSubs = new Set<(frame: ErrorFrame) => void>();
  const toolCallSubs = new Set<(frame: ToolCallFrame) => void>();
  const askSubs = new Set<(frame: AskFrame) => void>();
  const askEndSubs = new Set<(askId: string) => void>();
  const delegationSubs = new Set<(items: DelegationItem[]) => void>();
  const reasoningSubs = new Set<(frame: ReasoningFrame) => void>();
  const stateSubs = new Set<(state: WebSocketClientState) => void>();
  const resetSubs = new Set<() => void>();

  const commandSubs = new Set<(commands: BackendCommand[]) => void>();
  const commandReplySubs = new Set<(frame: CommandReplyFrame) => void>();
  let commands: BackendCommand[] = [];
  let ws: WebSocket | null = null;
  let ready = false;
  /** The `turn` size the backend last stated, where its `images` yes lives too. */
  let maxTurnBytes: number | undefined;
  let disposed = false;
  /** Between connect() and disconnect()/dispose() — only then does a close earn a reconnect. */
  let active = false;
  let delayMs = RECONNECT_MIN_MS;
  let readyTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  /** The vocabulary the backend last received, serialized, so only a real change resends it. */
  let sentVocabulary: string | null = null;
  /** The declared tools the backend last received, serialized, so only a real change resends them. */
  let sentTools: string | null = null;
  /** An attempt between its key lookup and its socket, where `ws` is not yet the one being opened. */
  let opening = false;
  /** Bumped by every connect(); an attempt whose key resolved under an older one reads it again. */
  let epoch = 0;
  let state: WebSocketClientState = { kind: "disconnected" };

  function setState(next: WebSocketClientState): void {
    if (JSON.stringify(state) === JSON.stringify(next)) return;
    if (state.kind === "ready" && next.kind !== "ready") {
      commands = [];
      dispatch(commandSubs, commands);
    }
    state = next;
    log.info("ws_state", next);
    for (const cb of stateSubs) cb(next);
  }

  function clearTimers(): void {
    if (readyTimer) clearTimeout(readyTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    readyTimer = null;
    reconnectTimer = null;
  }

  function sendFrame(
    frame: Record<string, unknown>,
    cap: number = WEBSOCKET_FRAME_MAX_BYTES,
  ): boolean {
    if (!ws) return false;
    const text = JSON.stringify(frame);
    const bytes = byteLength(text);
    if (bytes > cap) {
      log.warn("frame_oversize", { type: frame.type, bytes, direction: "out" });
      return false;
    }
    ws.send(text);
    return true;
  }

  /** The frame `sendTurn` puts on the wire; `imageRoom` measures the images' budget from it. */
  function turnFrame(turn: WebSocketTurnFrame): Record<string, unknown> {
    return { type: "turn", ...turn };
  }

  /** Sends the vocabulary when it differs from the one the backend last received. */
  function syncVocabulary(): void {
    if (!ready) return;
    const vocabulary = deps.vocabulary();
    const serialized = JSON.stringify(vocabulary);
    if (serialized === sentVocabulary) return;
    if (sendFrame({ type: "vocabulary", vocabulary })) sentVocabulary = serialized;
  }

  /** Sends the declared tools when they differ from the ones the backend last received. */
  function syncTools(): void {
    if (!ready) return;
    const tools = deps.tools();
    const serialized = JSON.stringify(tools);
    if (serialized === sentTools) return;
    if (sendFrame({ type: "tools", tools })) sentTools = serialized;
  }

  /** One broken subscriber is logged, not allowed to cost the rest of the frame's listeners. */
  function dispatch<T>(subs: Set<(value: T) => void>, value: T): void {
    for (const cb of subs) {
      try {
        cb(value);
      } catch (err) {
        log.warn("subscriber_failed", { error: String(err) });
      }
    }
  }

  function handleFrame(data: unknown, baseUrl: string): void {
    if (typeof data !== "string") return;
    if (byteLength(data) > WEBSOCKET_FRAME_MAX_BYTES) {
      log.warn("frame_oversize", { bytes: byteLength(data), direction: "in" });
      return;
    }
    let frame: Record<string, unknown>;
    try {
      frame = JSON.parse(data) as Record<string, unknown>;
    } catch (err) {
      log.warn("frame_parse_failed", { error: String(err) });
      return;
    }
    if (frame === null || typeof frame !== "object") return;

    switch (frame.type) {
      case "ready": {
        if (readyTimer) clearTimeout(readyTimer);
        readyTimer = null;
        ready = true;
        const stated = (frame as unknown as ReadyFrame).max_turn_bytes;
        maxTurnBytes =
          typeof stated === "number" && Number.isInteger(stated) && stated > 0 ? stated : undefined;
        const fault = commandsFault(frame.commands);
        if (fault !== null) log.warn("frame_malformed", { type: "ready", field: fault });
        commands = fault === null ? ((frame.commands as BackendCommand[] | undefined) ?? []) : [];
        dispatch(commandSubs, commands);
        delayMs = RECONNECT_MIN_MS;
        const chatId = typeof frame.chat_id === "string" ? frame.chat_id : deps.chatId();
        log.info("ws_ready", { chat_id: chatId });
        // The vocabulary and tools may have moved while the handshake was in flight; hello carried the old ones.
        syncVocabulary();
        syncTools();
        const named = (frame as unknown as ReadyFrame).version;
        setState({
          kind: "ready",
          chat_id: chatId,
          base_url: baseUrl,
          ...(typeof named === "string" && named !== "" ? { backend_version: named } : {}),
        });
        return;
      }
      case "command_reply": {
        const fault = commandReplyFault(frame);
        if (fault !== null) {
          log.warn("frame_malformed", { type: "command_reply", field: fault });
          return;
        }
        dispatch(commandReplySubs, frame as unknown as CommandReplyFrame);
        return;
      }
      case "render": {
        const fault = renderFrameFault(frame);
        if (fault !== null) {
          log.warn("frame_malformed", { type: "render", field: fault });
          return;
        }
        if (frame.reasoning !== undefined && typeof frame.reasoning !== "string") {
          delete frame.reasoning;
        }
        const render = frame as unknown as RenderFrame;
        dispatch(renderSubs, render);
        return;
      }
      case "speech": {
        const fault = speechFrameFault(frame);
        if (fault !== null) {
          log.warn("frame_malformed", { type: "speech", field: fault });
          return;
        }
        dispatch(speechSubs, frame as unknown as SpeechFrame);
        return;
      }
      case "turn_end": {
        if (typeof frame.turn_id !== "string") {
          log.warn("frame_malformed", { type: "turn_end", field: "turn_id" });
          return;
        }
        if (frame.usage !== undefined && !usageReadable(frame.usage)) delete frame.usage;
        const turnEnd = frame as unknown as TurnEndFrame;
        dispatch(turnEndSubs, turnEnd);
        return;
      }
      case "error": {
        const field =
          typeof frame.turn_id !== "string"
            ? "turn_id"
            : typeof frame.message !== "string"
              ? "message"
              : null;
        if (field !== null) {
          log.warn("frame_malformed", { type: "error", field });
          return;
        }
        dispatch(errorSubs, frame as unknown as ErrorFrame);
        return;
      }
      case "tool_status": {
        const field =
          typeof frame.turn_id !== "string"
            ? "turn_id"
            : frame.state !== "running" && frame.state !== "done" && frame.state !== "failed"
              ? "state"
              : typeof frame.tool_id !== "string"
                ? "tool_id"
                : frame.call_id !== undefined && typeof frame.call_id !== "string"
                  ? "call_id"
                  : null;
        if (field !== null) {
          log.warn("frame_malformed", { type: "tool_status", field });
          return;
        }
        if (frame.kind !== undefined && !(TOOL_KINDS as readonly unknown[]).includes(frame.kind))
          delete frame.kind;
        dispatch(toolStatusSubs, frame as unknown as ToolStatusFrame);
        return;
      }
      case "tool_call": {
        const fault = toolCallFrameFault(frame);
        if (fault !== null) {
          log.warn("frame_malformed", { type: "tool_call", field: fault });
          return;
        }
        dispatch(toolCallSubs, frame as unknown as ToolCallFrame);
        return;
      }
      case "ask": {
        const fault = askFrameFault(frame);
        if (fault !== null) {
          log.warn("frame_malformed", { type: "ask", field: fault });
          return;
        }
        const ask = frame.ask as AskFrame["ask"];
        dispatch(askSubs, {
          ...(frame as unknown as AskFrame),
          ask: {
            ...ask,
            questions: ask.questions.map(({ multiple, ...rest }) => ({
              ...rest,
              ...(multiple === true ? { multiple } : {}),
              choices: rest.choices ?? [],
            })),
          },
        });
        return;
      }
      case "ask_end": {
        if (typeof frame.ask_id !== "string" || frame.ask_id === "") {
          log.warn("frame_malformed", { type: "ask_end", field: "ask_id" });
          return;
        }
        dispatch(askEndSubs, frame.ask_id);
        return;
      }
      case "reasoning": {
        if (typeof frame.delta !== "string") {
          log.warn("frame_malformed", { type: "reasoning" });
          return;
        }
        if (typeof frame.turn_id !== "string" || frame.turn_id === "") {
          log.warn("frame_malformed", { type: "reasoning", field: "turn_id" });
          return;
        }
        if (frame.delta === "") return;
        dispatch(reasoningSubs, frame as unknown as ReasoningFrame);
        return;
      }
      case "delegations": {
        if (!Array.isArray(frame.items)) {
          log.warn("frame_malformed", { type: "delegations" });
          return;
        }
        const items = frame.items as DelegationItem[];
        dispatch(delegationSubs, items);
        return;
      }
      default:
        log.debug("frame_unknown", { type: String(frame.type) });
    }
  }

  function scheduleReconnect(code: number): void {
    if (disposed || !active) return;
    // Retrying a key the backend refuses only repeats the refusal; the socket waits for a
    // settings change or an explicit reconnectNow().
    if (code === AUTH_CLOSE_CODE) {
      delayMs = RECONNECT_MIN_MS;
      setState({ kind: "failed", code });
      return;
    }
    const wait = delayMs;
    delayMs = Math.min(delayMs * 2, RECONNECT_MAX_MS);
    setState({ kind: "reconnecting", delay_ms: wait });
    log.info("ws_reconnect", { delay_ms: wait });
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      setState({ kind: "connecting" });
      void open();
    }, wait);
  }

  async function open(): Promise<void> {
    let key: string | undefined;
    let socket: WebSocket;
    let url: string;
    let baseUrl: string;
    opening = true;
    try {
      let mine = epoch;
      key = await deps.getKey();
      // A connect() that arrived during the wait may carry an edited key — read it again rather
      // than opening on the one this attempt started with.
      while (epoch !== mine && !disposed && active) {
        mine = epoch;
        key = await deps.getKey();
      }
      if (disposed || !active) {
        opening = false;
        return;
      }
      baseUrl = deps.chatBaseUrl();
      url = webSocketClientUrl(baseUrl);
      socket = new WS(url);
    } catch (err) {
      // A rejected key or a constructor the platform refuses leaves nothing to close — retry from here.
      opening = false;
      log.warn("ws_open_failed", { error: String(err) });
      ws = null;
      scheduleReconnect(OPEN_FAILED_CODE);
      return;
    }
    opening = false;
    ws = socket;

    // Every handler is guarded on identity: a socket the client has moved on from still fires its
    // events on a later task, and must not touch the state of the one that replaced it.
    socket.onopen = () => {
      if (ws !== socket) return;
      log.info("ws_open", { url });
      const vocabulary = deps.vocabulary();
      sentVocabulary = JSON.stringify(vocabulary);
      const hello: Record<string, unknown> = {
        type: "hello",
        version: deps.version(),
        key: key ?? "",
        chat_id: deps.chatId(),
        accepts: ACCEPTED_FRAMES,
        vocabulary,
      };
      const tools = deps.tools();
      sentTools = JSON.stringify(tools);
      if (tools.length > 0) hello.tools = tools;
      sendFrame(hello);
      readyTimer = setTimeout(() => {
        readyTimer = null;
        log.warn("ws_ready_timeout", { wait_ms: READY_WAIT_MS });
        socket.close(NORMAL_CLOSE_CODE);
      }, READY_WAIT_MS);
    };

    socket.onmessage = (ev: { data: unknown }) => {
      if (ws !== socket) return;
      handleFrame(ev.data, baseUrl);
    };

    socket.onclose = (ev: { code: number }) => {
      if (ws !== socket) {
        log.debug("ws_close.stale", { code: ev.code });
        return;
      }
      if (readyTimer) clearTimeout(readyTimer);
      readyTimer = null;
      ws = null;
      ready = false;
      maxTurnBytes = undefined;
      sentVocabulary = null;
      sentTools = null;
      log.info("ws_close", { code: ev.code });
      if (disposed || !active) {
        setState({ kind: "disconnected" });
        return;
      }
      scheduleReconnect(ev.code);
    };
  }

  function subscribe<T>(set: Set<T>, cb: T): () => void {
    set.add(cb);
    return () => {
      set.delete(cb);
    };
  }

  return {
    connect(): void {
      if (disposed || active) return;
      epoch++;
      // An attempt already between its key lookup and its socket is the one this would start; a
      // disconnect() during that wait is undone here so the single attempt continues instead of
      // a second socket opening behind it.
      if (opening) {
        active = true;
        delayMs = RECONNECT_MIN_MS;
        setState({ kind: "connecting" });
        return;
      }
      // An unconfigured endpoint resolves against the app's own origin, which is never a backend.
      if (!deps.chatBaseUrl().trim()) {
        log.warn("ws_not_configured", { missing: "chat_base_url" });
        setState({ kind: "disconnected" });
        return;
      }
      active = true;
      delayMs = RECONNECT_MIN_MS;
      setState({ kind: "connecting" });
      void open();
    },

    disconnect(): void {
      active = false;
      clearTimers();
      ready = false;
      maxTurnBytes = undefined;
      sentVocabulary = null;
      sentTools = null;
      const socket = ws;
      ws = null;
      socket?.close(NORMAL_CLOSE_CODE);
      setState({ kind: "disconnected" });
    },

    reconnectNow(): void {
      if (disposed || !active) return;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      // An attempt already in flight is the one this would start.
      if (opening || ws !== null) return;
      setState({ kind: "connecting" });
      void open();
    },

    dispose(): void {
      disposed = true;
      active = false;
      clearTimers();
      renderSubs.clear();
      toolCallSubs.clear();
      askSubs.clear();
      askEndSubs.clear();
      speechSubs.clear();
      turnEndSubs.clear();
      toolStatusSubs.clear();
      delegationSubs.clear();
      reasoningSubs.clear();
      resetSubs.clear();
      ws?.close(NORMAL_CLOSE_CODE);
      ws = null;
      ready = false;
      maxTurnBytes = undefined;
      setState({ kind: "disconnected" });
      stateSubs.clear();
      commandSubs.clear();
      commandReplySubs.clear();
    },

    sendTurn(turn): boolean {
      if (!ready) {
        log.warn("turn_not_ready", { turn_id: turn.turn_id, state: state.kind });
        return false;
      }
      const frame = turnFrame(turn);
      // Images ride only to a backend that stated a turn size; they would burst the 256 KiB cap.
      if (maxTurnBytes === undefined && turn.images?.length) {
        delete frame.images;
        log.warn("images_unsupported", { turn_id: turn.turn_id, count: turn.images.length });
      }
      return sendFrame(frame, maxTurnBytes);
    },

    imageRoom(turn): number | undefined {
      if (maxTurnBytes === undefined) return undefined;
      const frame = turnFrame(turn);
      frame.images = [];
      return maxTurnBytes - byteLength(JSON.stringify(frame));
    },

    turnSize(turn) {
      return {
        bytes: byteLength(JSON.stringify(turnFrame(turn))),
        cap: maxTurnBytes ?? WEBSOCKET_FRAME_MAX_BYTES,
      };
    },

    sendReset(): boolean {
      if (!ready) {
        log.warn("reset_not_ready", { state: state.kind });
        return false;
      }
      if (!sendFrame({ type: "reset" })) return false;
      for (const cb of resetSubs) cb();
      return true;
    },

    onReset: (cb) => subscribe(resetSubs, cb),

    sendStop(turnIds): boolean {
      if (!ready) {
        log.warn("stop_not_ready", { state: state.kind });
        return false;
      }
      return sendFrame({ type: "stop", turn_ids: turnIds });
    },

    sendToolResult(frame): boolean {
      if (!ready) return false;
      return sendFrame(
        frame as unknown as Record<string, unknown>,
        frame.images?.length ? maxTurnBytes : undefined,
      );
    },

    sendAnswer(frame): boolean {
      if (!ready) return false;
      return sendFrame({ ...frame });
    },

    getMaxTurnBytes: () => maxTurnBytes,
    sendPlayback(frame): boolean {
      if (!ready) return false;
      return sendFrame({ ...frame });
    },

    sendVocabulary: syncVocabulary,
    sendTools: syncTools,

    onRender: (cb) => subscribe(renderSubs, cb),
    onSpeech: (cb) => subscribe(speechSubs, cb),
    onTurnEnd: (cb) => subscribe(turnEndSubs, cb),
    onToolStatus: (cb) => subscribe(toolStatusSubs, cb),
    onError: (cb) => subscribe(errorSubs, cb),
    onToolCall: (cb) => subscribe(toolCallSubs, cb),
    onAsk: (cb) => subscribe(askSubs, cb),
    onAskEnd: (cb) => subscribe(askEndSubs, cb),
    onDelegations: (cb) => subscribe(delegationSubs, cb),
    onReasoning: (cb) => subscribe(reasoningSubs, cb),
    onState: (cb) => subscribe(stateSubs, cb),
    getState: () => state,
    getCommands: () => commands,
    onCommands: (cb) => subscribe(commandSubs, cb),
    onCommandReply: (cb) => subscribe(commandReplySubs, cb),
    sendCommand(frame) {
      if (!ready) return false;
      return sendFrame({ ...frame });
    },
  };
}
