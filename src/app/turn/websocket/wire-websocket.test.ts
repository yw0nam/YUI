/**
 * wire-websocket.test.ts — routing an open WebSocket client into the client.
 */

import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { ToolStatus, Usage } from "../../../contract";
import { PRE_SPEECH_TIMEOUT_MS } from "../../../dispatcher/backend/idle-watchdog";
import { makeTurnOutput, userEnv } from "../../../dispatcher/test-helpers";
import { createTurnLog, type TurnLog } from "../../../dispatcher/turn/turn";
import {
  createTurnFeed,
  type ToolActivity,
  type TurnFeed,
} from "../../../dispatcher/turn/turn-feed";
import { createWebSocketTurns } from "../../../dispatcher/turn/websocket-turn";
import { createDelegationsStore } from "../../../io/bridge/delegations/delegations-store";
import { createReasoningStore } from "../../../io/bridge/reasoning/reasoning-store";
import type { ChatHistoryEntry } from "../../../io/chat/conversation/chat-history-store";
import { type ClientTool, createClientToolRegistry } from "../../../io/chat/tools/client-tools";
import type { WebSocketClientState } from "../../../io/chat/websocket/websocket-client";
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
import { getToolLabel } from "../../../ui/chips/tool-labels";

import { wireStopButton, wireWebSocketMode, wireWebSocketTransport } from "./wire-websocket";

function fakeSocket() {
  let renderCb: ((frame: RenderFrame) => void) | null = null;
  let speechCb: ((frame: SpeechFrame) => void) | null = null;
  let turnEndCb: ((frame: TurnEndFrame) => void) | null = null;
  let delegationsCb: ((items: DelegationItem[]) => void) | null = null;
  let reasoningCb: ((frame: ReasoningFrame) => void) | null = null;
  let stateCb: ((state: WebSocketClientState) => void) | null = null;
  let toolStatusCb: ((frame: ToolStatusFrame) => void) | null = null;
  let toolCallCb: ((frame: ToolCallFrame) => void) | null = null;
  let errorCb: ((frame: ErrorFrame) => void) | null = null;
  let resetCb: (() => void) | null = null;
  return {
    sendVocabulary: vi.fn(),
    onRender(cb: (frame: RenderFrame) => void) {
      renderCb = cb;
      return () => {
        renderCb = null;
      };
    },
    onSpeech(cb: (frame: SpeechFrame) => void) {
      speechCb = cb;
      return () => {
        speechCb = null;
      };
    },
    onTurnEnd(cb: (frame: TurnEndFrame) => void) {
      turnEndCb = cb;
      return () => {
        turnEndCb = null;
      };
    },
    onDelegations(cb: (items: DelegationItem[]) => void) {
      delegationsCb = cb;
      return () => {
        delegationsCb = null;
      };
    },
    onReasoning(cb: (frame: ReasoningFrame) => void) {
      reasoningCb = cb;
      return () => {
        reasoningCb = null;
      };
    },
    onState(cb: (state: WebSocketClientState) => void) {
      stateCb = cb;
      return () => {
        stateCb = null;
      };
    },
    onToolStatus(cb: (frame: ToolStatusFrame) => void) {
      toolStatusCb = cb;
      return () => {
        toolStatusCb = null;
      };
    },
    onToolCall(cb: (frame: ToolCallFrame) => void) {
      toolCallCb = cb;
      return () => {
        toolCallCb = null;
      };
    },
    onError(cb: (frame: ErrorFrame) => void) {
      errorCb = cb;
      return () => {
        errorCb = null;
      };
    },
    onReset(cb: () => void) {
      resetCb = cb;
      return () => {
        resetCb = null;
      };
    },
    pushReset(): void {
      resetCb?.();
    },
    sendToolResult: vi.fn((_frame: ToolResultFrame) => true),
    getMaxTurnBytes: () => undefined,
    pushError(frame: ErrorFrame): void {
      errorCb?.(frame);
    },
    pushToolCall(frame: ToolCallFrame): void {
      toolCallCb?.(frame);
    },
    pushRender(frame: RenderFrame): void {
      renderCb?.(frame);
    },
    pushSpeech(frame: SpeechFrame): void {
      speechCb?.(frame);
    },
    pushTurnEnd(frame: TurnEndFrame): void {
      turnEndCb?.(frame);
    },
    pushDelegations(items: DelegationItem[]): void {
      delegationsCb?.(items);
    },
    pushReasoning(frame: ReasoningFrame): void {
      reasoningCb?.(frame);
    },
    pushState(state: WebSocketClientState): void {
      stateCb?.(state);
    },
    pushToolStatus(frame: ToolStatusFrame): void {
      toolStatusCb?.(frame);
    },
    hasRenderSubscriber: () => renderCb !== null,
    hasSpeechSubscriber: () => speechCb !== null,
    hasTurnEndSubscriber: () => turnEndCb !== null,
    hasDelegationsSubscriber: () => delegationsCb !== null,
    hasReasoningSubscriber: () => reasoningCb !== null,
    hasStateSubscriber: () => stateCb !== null,
    hasToolStatusSubscriber: () => toolStatusCb !== null,
    hasErrorSubscriber: () => errorCb !== null,
  };
}

function fakeMotionSettings() {
  const subs = new Set<() => void>();
  return {
    subscribe(cb: () => void) {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    change(): void {
      for (const cb of subs) cb();
    },
    count: () => subs.size,
  };
}

const RENDER: RenderFrame = {
  type: "render",
  turn_id: "7",
  source: "hermes",
  segments: [{ cues: [{ emotion_id: "happy" }], speech: "All green." }],
};

function fakeLog() {
  return { info: vi.fn(), warn: () => {}, error: () => {}, debug: vi.fn() };
}

let socket: ReturnType<typeof fakeSocket>;
let turnOutput: ReturnType<typeof makeTurnOutput>;
let webSocketTurns: ReturnType<typeof createWebSocketTurns>;
let delegations: ReturnType<typeof createDelegationsStore>;
let delegationHistory: { merge: Mock<(items: DelegationItem[]) => void> };
let reasoning: ReturnType<typeof createReasoningStore>;
let records: unknown[];
let transcript: ChatHistoryEntry[];
let log: ReturnType<typeof fakeLog>;
let toolStatusSink: Mock<(status: ToolStatus) => void>;
let activities: ToolActivity[];
let turnsOver: string[];
let turnFeed: TurnFeed;
let turnLog: TurnLog;
let onUsage: Mock<(usage: Usage) => void>;

function wire(
  feed: TurnFeed = turnFeed,
  tools: readonly ClientTool[] = [],
  more: Partial<Parameters<typeof wireWebSocketTransport>[0]> = {},
) {
  return wireWebSocketTransport({
    socket,
    tools: createClientToolRegistry(tools),
    turnOutput,
    webSocketTurns,
    delegations,
    delegationHistory,
    turnFeed: feed,
    appendTurnRecord: (record) => records.push(record),
    appendTranscript: (entry) => transcript.push(entry),
    reportSpokeText: (turnId, spoke) => turnLog.setSpokeText(turnId, spoke),
    hold: { suspended: () => false, subscribe: () => () => {} },
    onUsage,
    log,
    ...more,
  });
}

beforeEach(() => {
  socket = fakeSocket();
  turnOutput = makeTurnOutput();
  webSocketTurns = createWebSocketTurns();
  delegations = createDelegationsStore();
  delegationHistory = { merge: vi.fn() };
  reasoning = createReasoningStore();
  records = [];
  transcript = [];
  log = fakeLog();
  toolStatusSink = vi.fn();
  activities = [];
  turnsOver = [];
  turnFeed = createTurnFeed({
    onToolStatus: toolStatusSink,
    reasoning,
    onToolActivity: (activity) => activities.push(activity),
    onTurnOver: (owner) => turnsOver.push(owner),
  });
  turnLog = createTurnLog();
  onUsage = vi.fn();
});

describe("wireWebSocketTransport", () => {
  it("plays a render frame through the turn output", () => {
    wire();
    socket.pushRender(RENDER);

    expect(turnOutput.cueWithSpeech).toHaveBeenCalledWith({ emotion_id: "happy" });
    // The trailing newline is the segment boundary render-turn closes each segment with.
    expect(turnOutput.delta).toHaveBeenCalledWith("All green.\n", {
      turn_id: "7",
      event_name: "backend",
    });
    expect(records).toHaveLength(1);
  });

  it("marks the turn the render belongs to as having spoken text", () => {
    const turn = turnLog.begin(userEnv());
    webSocketTurns.opened(String(turn.id), turn.trigger.event_name);
    wire();
    socket.pushTurnEnd({ type: "turn_end", turn_id: String(turn.id) });
    socket.pushRender({ ...RENDER, turn_id: String(turn.id) });

    expect(turnLog.didSpeakText()).toBe(true);
    expect(turnOutput.delta).toHaveBeenCalledWith("All green.\n", {
      turn_id: String(turn.id),
      event_name: turn.trigger.event_name,
    });
  });

  it("leaves the turn's flag alone for a render whose id names no ledger turn", () => {
    const turn = turnLog.begin(userEnv());
    wire();
    socket.pushRender({ ...RENDER, turn_id: "hermes-3" });
    socket.pushRender({ ...RENDER, turn_id: ` ${turn.id}` });

    expect(turnLog.didSpeakText()).toBe(false);
  });

  it("keeps the flag when a silent frame follows a spoken one in the same turn", () => {
    const turn = turnLog.begin(userEnv());
    wire();
    socket.pushRender({ ...RENDER, turn_id: String(turn.id) });
    socket.pushRender({
      ...RENDER,
      turn_id: String(turn.id),
      segments: [{ cues: [{ emotion_id: "sad" }], speech: "[SILENT]" }],
    });

    expect(turnLog.didSpeakText()).toBe(true);
  });

  it("puts a spoken reply in the transcript it was given", () => {
    wire();
    socket.pushRender(RENDER);

    expect(transcript).toEqual([
      { role: "assistant", text: "All green.", ts: expect.any(Number), turn_id: "7" },
    ]);
  });

  it("sends a silent frame's cues out as a speechless cue", () => {
    wire();
    socket.pushRender({
      type: "render",
      turn_id: "hermes-1",
      source: "hermes",
      segments: [{ cues: [{ emotion_id: "sad" }], speech: "[SILENT]" }],
    });

    expect(turnOutput.silentCue).toHaveBeenCalledWith({ emotion_id: "sad" });
  });

  it("replaces the delegations list with each frame", () => {
    wire();
    socket.pushDelegations([
      { id: "d-1", title: "Sort the list", started_at: 1, state: "running" },
    ]);

    expect(delegations.get().map((d) => d.id)).toEqual(["d-1"]);
  });

  it("folds a delegations frame into the history before the live list replaces", () => {
    wire();
    const replace = vi.spyOn(delegations, "replace");
    const items: DelegationItem[] = [
      { id: "d-1", title: "Sort the list", started_at: 1, state: "running" },
    ];
    socket.pushDelegations(items);

    expect(delegationHistory.merge).toHaveBeenCalledWith(items);
    expect(delegationHistory.merge.mock.invocationCallOrder[0]).toBeLessThan(
      replace.mock.invocationCallOrder[0],
    );
  });

  it("logs one info line per delegations frame with the total and running counts", () => {
    wire();
    socket.pushDelegations([
      { id: "d-1", title: "Sort the list", started_at: 1, state: "running" },
      { id: "d-2", title: "Done already", started_at: 1, state: "done", ended_at: 2 },
    ]);

    expect(log.info).toHaveBeenCalledExactlyOnceWith("delegations", { total: 2, running: 1 });
  });

  it("appends a reasoning delta into the reasoning store", () => {
    wire();
    socket.pushReasoning({ type: "reasoning", turn_id: "7", delta: "A" });
    socket.pushReasoning({ type: "reasoning", turn_id: "7", delta: "B" });

    expect(reasoning.get()).toEqual({ text: "AB", live: true });
  });

  it("closes the live reasoning cycle with the render frame's reasoning", () => {
    wire();
    socket.pushReasoning({ type: "reasoning", turn_id: "7", delta: "A" });
    socket.pushRender({ ...RENDER, reasoning: "AB" });

    expect(reasoning.get()).toEqual({ text: "AB", live: false });
  });

  it("ends the live reasoning cycle on the turn's turn_end when no render comes", () => {
    wire();
    webSocketTurns.opened("7", "user.text_submitted");
    socket.pushReasoning({ type: "reasoning", turn_id: "7", delta: "A" });
    expect(reasoning.get()).toEqual({ text: "A", live: true });

    socket.pushTurnEnd({ type: "turn_end", turn_id: "7" });

    expect(reasoning.get()).toEqual({ text: "", live: false });
  });

  it("drops a reasoning delta of a turn the user stopped", () => {
    wire();
    webSocketTurns.opened("7", "user.text_submitted");
    webSocketTurns.cut();
    socket.pushReasoning({ type: "reasoning", turn_id: "7", delta: "A" });

    expect(reasoning.get()).toEqual({ text: "", live: false });
  });

  it("abandons the reasoning still streaming for a turn the user stopped", () => {
    wire();
    webSocketTurns.opened("7", "user.text_submitted");
    socket.pushReasoning({ type: "reasoning", turn_id: "7", delta: "A" });
    webSocketTurns.cut();
    socket.pushRender({ ...RENDER, reasoning: "AB" });

    expect(reasoning.get()).toEqual({ text: "", live: false });
  });

  it("hands the usage a turn_end carries to the usage consumer once", () => {
    wire();
    const usage = { input_tokens: 1200, output_tokens: 80, total_tokens: 1280 };
    socket.pushTurnEnd({ type: "turn_end", turn_id: "7", usage });

    expect(onUsage).toHaveBeenCalledTimes(1);
    expect(onUsage).toHaveBeenCalledWith(usage);
  });

  it("leaves the usage consumer alone when a turn_end carries none", () => {
    wire();
    socket.pushTurnEnd({ type: "turn_end", turn_id: "7" });

    expect(onUsage).not.toHaveBeenCalled();
  });

  it("forgets the turn and logs it when its turn_end arrives", () => {
    wire();
    webSocketTurns.opened("7", "user.text_submitted");

    socket.pushTurnEnd({ type: "turn_end", turn_id: "7" });

    expect(log.info).toHaveBeenCalledWith("websocket.turn_end", { turn_id: "7" });
    webSocketTurns.cut();
    expect(webSocketTurns.isCut("7")).toBe(false);
  });

  it("keeps a reasoning text an earlier render finished when a later frame is dropped", () => {
    wire();
    webSocketTurns.opened("7", "user.text_submitted");
    socket.pushReasoning({ type: "reasoning", turn_id: "7", delta: "A" });
    socket.pushRender({ ...RENDER, reasoning: "AB" });
    webSocketTurns.opened("8", "user.text_submitted");
    webSocketTurns.cut();
    socket.pushRender({ ...RENDER, turn_id: "8", reasoning: "CD" });

    expect(reasoning.get()).toEqual({ text: "AB", live: false });
  });

  it("interrupts the reasoning on a non-ready socket state", () => {
    wire();
    socket.pushReasoning({ type: "reasoning", turn_id: "7", delta: "A" });
    socket.pushState({ kind: "reconnecting", delay_ms: 1_000 });

    expect(reasoning.get()).toEqual({ text: "", live: false });
  });

  it("hands every tool_status frame to the tool-status sink and the turn's waiter", () => {
    wire();
    const waiter = vi.fn();
    webSocketTurns.opened("7", "user.text_submitted");
    void webSocketTurns.awaitTurnEnd("7", { onToolStatus: waiter });
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      state: "running",
      tool_id: "read_file",
    });

    expect(toolStatusSink).toHaveBeenCalledWith({ state: "running", tool_id: "read_file" });
    expect(waiter).toHaveBeenCalledWith("running", "read_file");
  });

  it("calls the tool-status sink for a frame of a turn with no waiter", () => {
    wire();
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "hermes-1",
      state: "done",
      tool_id: "read_file",
    });

    expect(toolStatusSink).toHaveBeenCalledWith({ state: "done", tool_id: "read_file" });
  });

  it("hands a frame's call_id and kind to the feed", () => {
    wire();
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      state: "running",
      tool_id: "web_search",
      call_id: "c-9",
      kind: "web",
    });

    expect(activities).toEqual([
      { turn: "websocket:turn:7", key: "id:c-9", state: "running", panel: "web" },
    ]);
  });

  it("takes a declared tool's panel from its record", () => {
    const readFile: ClientTool = {
      name: "yui_read_file",
      definition: {
        type: "function",
        function: {
          name: "yui_read_file",
          description: "dummy",
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      },
      execute: async () => "file",
      waitMs: 2000,
      panel: "files",
    };
    wire(turnFeed, [readFile]);
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      state: "running",
      tool_id: "yui_read_file",
      kind: "web",
    });

    expect(activities).toEqual([
      { turn: "websocket:turn:7", key: "tool:yui_read_file", state: "running", panel: "files" },
    ]);
  });

  it("ends a cut turn's owner in the feed", () => {
    wire();
    webSocketTurns.opened("7", "user.text_submitted");
    webSocketTurns.cut();

    expect(turnsOver).toEqual(["websocket:turn:7"]);
  });

  it("flows one idle to the chip when a turn ends with its tool still running", () => {
    wire();
    webSocketTurns.opened("7", "user.text_submitted");
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      state: "running",
      tool_id: "read_file",
    });
    socket.pushTurnEnd({ type: "turn_end", turn_id: "7" });

    expect(toolStatusSink).toHaveBeenLastCalledWith({ state: "idle" });
  });

  it("a turn_end for another turn leaves the running tool's chip alone", () => {
    wire();
    webSocketTurns.opened("7", "user.text_submitted");
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      state: "running",
      tool_id: "read_file",
    });
    socket.pushTurnEnd({ type: "turn_end", turn_id: "hermes-1" });

    expect(toolStatusSink).not.toHaveBeenCalledWith({ state: "idle" });

    socket.pushTurnEnd({ type: "turn_end", turn_id: "7" });

    expect(toolStatusSink).toHaveBeenCalledWith({ state: "idle" });
  });

  it("never flows idle behind a done frame, so the chip's done hold is not cut short", () => {
    wire();
    webSocketTurns.opened("7", "user.text_submitted");
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      state: "running",
      tool_id: "read_file",
    });
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      state: "done",
      tool_id: "read_file",
    });
    socket.pushTurnEnd({ type: "turn_end", turn_id: "7" });

    expect(toolStatusSink.mock.calls).toEqual([
      [{ state: "running", tool_id: "read_file" }],
      [{ state: "done", tool_id: "read_file" }],
    ]);
  });

  it("flows one idle to the chip when the socket leaves ready with a tool still running", () => {
    wire();
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      state: "running",
      tool_id: "read_file",
    });
    socket.pushState({ kind: "reconnecting", delay_ms: 1_000 });

    expect(toolStatusSink).toHaveBeenLastCalledWith({ state: "idle" });
  });

  it("never lights the chip for a frame of a turn the user stopped", () => {
    wire();
    webSocketTurns.opened("7", "user.text_submitted");
    webSocketTurns.cut();
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      state: "running",
      tool_id: "read_file",
    });

    expect(toolStatusSink).not.toHaveBeenCalled();
  });

  it("drops every subscription on dispose", () => {
    const dispose = wire();
    dispose();

    expect(socket.hasRenderSubscriber()).toBe(false);
    expect(socket.hasSpeechSubscriber()).toBe(false);
    expect(socket.hasTurnEndSubscriber()).toBe(false);
    expect(socket.hasDelegationsSubscriber()).toBe(false);
    expect(socket.hasReasoningSubscriber()).toBe(false);
    expect(socket.hasStateSubscriber()).toBe(false);
    expect(socket.hasToolStatusSubscriber()).toBe(false);
    expect(socket.hasErrorSubscriber()).toBe(false);
  });
});

describe("wireWebSocketTransport — error frames", () => {
  it("hands the frame's message to the turn's waiter, which still ends on the turn_end", async () => {
    wire();
    const onError = vi.fn();
    webSocketTurns.opened("7", "user.text_submitted");
    const ended = webSocketTurns.awaitTurnEnd("7", { onError });

    socket.pushError({ type: "error", turn_id: "7", message: "rate limit reached" });
    socket.pushTurnEnd({ type: "turn_end", turn_id: "7" });

    expect(onError).toHaveBeenCalledWith("rate limit reached");
    await expect(ended).resolves.toBe("ended");
    expect(log.info).toHaveBeenCalledWith("websocket.error", {
      turn_id: "7",
      message: "rate limit reached",
    });
  });

  it("leaves another turn's waiter alone", () => {
    wire();
    const onError = vi.fn();
    webSocketTurns.opened("7", "user.text_submitted");
    void webSocketTurns.awaitTurnEnd("7", { onError });

    socket.pushError({ type: "error", turn_id: "hermes-1", message: "boom" });

    expect(onError).not.toHaveBeenCalled();
  });

  it("drops the frame of a turn the user stopped", () => {
    wire();
    const onError = vi.fn();
    webSocketTurns.opened("7", "user.text_submitted");
    void webSocketTurns.awaitTurnEnd("7", { onError });
    webSocketTurns.cut();

    socket.pushError({ type: "error", turn_id: "7", message: "boom" });

    expect(onError).not.toHaveBeenCalled();
    expect(log.info).not.toHaveBeenCalledWith("websocket.error", expect.anything());
  });
});

describe("wireWebSocketTransport — tool calls", () => {
  const look: ClientTool = {
    name: "look",
    definition: {
      type: "function",
      function: {
        name: "look",
        description: "dummy",
        parameters: { type: "object", properties: {}, additionalProperties: false },
      },
    },
    execute: async () => '{"moving":false}',
    waitMs: 2000,
  };
  const frame = (id: string, turnId: string): ToolCallFrame => ({
    type: "tool_call",
    id,
    turn_id: turnId,
    name: "look",
    arguments: { at: "body" },
  });

  it("runs a tool_call from the socket and sends its tool_result", async () => {
    wire(turnFeed, [look]);
    socket.pushToolCall(frame("c1", "7"));

    await vi.waitFor(() =>
      expect(socket.sendToolResult).toHaveBeenCalledWith({
        type: "tool_result",
        id: "c1",
        turn_id: "7",
        result: '{"moving":false}',
      }),
    );
  });

  it.each<[string, (dispose: () => void) => void]>([
    ["a cut of its turn", () => void webSocketTurns.cut()],
    ["the socket leaving ready", () => socket.pushState({ kind: "reconnecting", delay_ms: 1_000 })],
    ["a session reset", () => socket.pushReset()],
    ["disposal", (dispose) => dispose()],
  ])("aborts a running call's signal on %s", async (_name, act) => {
    let signal: AbortSignal | undefined;
    const slow: ClientTool = {
      ...look,
      execute: (_args, s) => {
        signal = s;
        return new Promise((resolve) =>
          s?.addEventListener("abort", () => resolve("cancelled: nothing ran")),
        );
      },
    };
    webSocketTurns.opened("7", "user.text_submitted");
    const dispose = wire(turnFeed, [slow]);
    socket.pushToolCall(frame("c1", "7"));
    await vi.waitFor(() => expect(signal?.aborted).toBe(false));

    act(dispose);

    expect(signal?.aborted).toBe(true);
  });

  it("shows a client-run tool's status from its own run; the backend's still counts as a frame", async () => {
    let finish: ((result: string) => void) | undefined;
    const pluginCall: ClientTool = {
      ...look,
      name: "yui_run",
      localStatus: true,
      execute: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    };
    webSocketTurns.opened("7", "user.text_submitted");
    const onFrame = vi.fn();
    void webSocketTurns.awaitTurnEnd("7", { onFrame });
    wire(turnFeed, [pluginCall]);
    socket.pushToolCall({
      ...frame("c1", "7"),
      name: "yui_run",
      arguments: { code: "return 1" },
    });
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      state: "done",
      tool_id: "yui_run",
    });

    expect(toolStatusSink.mock.calls).toEqual([[{ state: "running", tool_id: "yui_run" }]]);
    expect(onFrame).toHaveBeenCalledTimes(1);

    finish?.("The tool's result text.\n{}");
    await vi.waitFor(() =>
      expect(toolStatusSink).toHaveBeenLastCalledWith({ state: "done", tool_id: "yui_run" }),
    );
  });

  it("shows no status for a client-run call that belongs to no turn", async () => {
    const run: ClientTool = {
      ...look,
      name: "yui_run",
      localStatus: true,
      execute: async () => "ok",
    };
    wire(turnFeed, [run]);
    socket.pushToolCall({ ...frame("c1", ""), name: "yui_run", arguments: { code: "return 1" } });
    await vi.waitFor(() => expect(socket.sendToolResult).toHaveBeenCalled());

    expect(toolStatusSink).not.toHaveBeenCalled();
    expect(activities).toEqual([]);
  });

  it("a client-run call reports under its turn with its call id", async () => {
    let finish: ((result: string) => void) | undefined;
    const run: ClientTool = {
      ...look,
      name: "yui_run",
      localStatus: true,
      execute: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    };
    wire(turnFeed, [run]);
    socket.pushToolCall({ ...frame("c1", "7"), name: "yui_run", arguments: { code: "return 1" } });
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));

    expect(activities).toEqual([{ turn: "websocket:turn:7", key: "id:c1", state: "running" }]);

    finish?.("ok");
    await vi.waitFor(() => expect(socket.sendToolResult).toHaveBeenCalled());
    expect(activities).toEqual([
      { turn: "websocket:turn:7", key: "id:c1", state: "running" },
      { turn: "websocket:turn:7", key: "id:c1", state: "done" },
    ]);
  });

  it("a client-run call's terminal state leaves a newer running chip alone", async () => {
    let finish: ((result: string) => void) | undefined;
    const pluginCall: ClientTool = {
      ...look,
      name: "yui_run",
      localStatus: true,
      execute: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    };
    wire(turnFeed, [pluginCall]);
    socket.pushToolCall({
      ...frame("c1", "7"),
      name: "yui_run",
      arguments: { code: "return 1" },
    });
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      state: "running",
      tool_id: "read_file",
    });
    finish?.("cancelled: nothing ran");
    await vi.waitFor(() => expect(socket.sendToolResult).toHaveBeenCalled());

    expect(toolStatusSink).toHaveBeenLastCalledWith({ state: "running", tool_id: "read_file" });
  });

  it("labels the status label with what a running yui_run reports, until the call settles", async () => {
    let report: (id: string) => void = () => {};
    let finish: ((result: string) => void) | undefined;
    const run: ClientTool = {
      ...look,
      name: "yui_run",
      localStatus: true,
      execute: (_args, _signal, call) => {
        report = (id) => call?.status?.(id);
        report("look");
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    };
    wire(turnFeed, [run]);
    socket.pushToolCall({ ...frame("c1", "7"), name: "yui_run", arguments: { code: "" } });
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));

    const shown = toolStatusSink.mock.lastCall?.[0];
    expect(shown).toEqual({ state: "running", tool_id: "look" });
    expect(getToolLabel(shown?.tool_id ?? "")).toBe("Looking…");

    finish?.('{"status":"completed","result":null,"logs":[]}');
    await vi.waitFor(() => expect(socket.sendToolResult).toHaveBeenCalled());
    report("threads");

    expect(toolStatusSink).toHaveBeenLastCalledWith({ state: "done", tool_id: "look" });
  });

  it("keeps a background tool-only turn's call and render playing after a user message cuts", async () => {
    wire(turnFeed, [look]);
    webSocketTurns.opened("7", "user.text_submitted");
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "hermes-bg",
      state: "running",
      tool_id: "web_search",
    });
    webSocketTurns.cut({ includeBackgroundTools: false });

    socket.pushToolCall(frame("c-bg", "hermes-bg"));
    await vi.waitFor(() =>
      expect(socket.sendToolResult).toHaveBeenCalledWith({
        type: "tool_result",
        id: "c-bg",
        turn_id: "hermes-bg",
        result: '{"moving":false}',
      }),
    );

    socket.pushRender({ ...RENDER, turn_id: "hermes-bg" });
    expect(turnOutput.delta).toHaveBeenCalledWith("All green.\n", {
      turn_id: "hermes-bg",
      event_name: "backend",
    });
  });

  it("refuses a tool_call of a turn the user cut", () => {
    wire(turnFeed, [look]);
    webSocketTurns.opened("9", "user.text_submitted");
    webSocketTurns.cut();
    socket.pushToolCall(frame("c2", "9"));

    expect(socket.sendToolResult).toHaveBeenCalledWith({
      type: "tool_result",
      id: "c2",
      turn_id: "9",
      result: "error: turn stopped",
    });
  });

  it("refuses a tool_call that arrives after the stopped turn's turn_end", async () => {
    const execute = vi.fn(async () => '{"moving":false}');
    wire(turnFeed, [{ ...look, execute }]);
    webSocketTurns.opened("9", "user.text_submitted");
    webSocketTurns.cut();
    socket.pushTurnEnd({ type: "turn_end", turn_id: "9" });
    socket.pushToolCall(frame("c2", "9"));

    await vi.waitFor(() =>
      expect(socket.sendToolResult).toHaveBeenCalledWith({
        type: "tool_result",
        id: "c2",
        turn_id: "9",
        result: "error: turn stopped",
      }),
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it.each<[string, () => void]>([
    ["a cut of its turn", () => void webSocketTurns.cut()],
    ["a session reset", () => socket.pushReset()],
  ])("retires a running local-status call on %s", async (_name, act) => {
    let signal: AbortSignal | undefined;
    const run: ClientTool = {
      ...look,
      name: "yui_run",
      localStatus: true,
      panel: "terminal",
      execute: (_args, s) => {
        signal = s;
        return new Promise((resolve) =>
          s?.addEventListener("abort", () => resolve("cancelled: nothing ran")),
        );
      },
    };
    webSocketTurns.opened("7", "user.text_submitted");
    wire(turnFeed, [run]);
    socket.pushToolCall({
      type: "tool_call",
      id: "c1",
      turn_id: "7",
      name: "yui_run",
      arguments: { code: "return 1" },
    });
    await vi.waitFor(() =>
      expect(toolStatusSink).toHaveBeenCalledWith({ state: "running", tool_id: "yui_run" }),
    );

    act();
    await vi.waitFor(() => expect(toolStatusSink).toHaveBeenLastCalledWith({ state: "idle" }));

    await vi.waitFor(() => expect(signal?.aborted).toBe(true));
    await vi.waitFor(() => expect(socket.sendToolResult).toHaveBeenCalled());
    expect(toolStatusSink).toHaveBeenLastCalledWith({ state: "idle" });
  });
});

describe("wireWebSocketTransport — speech frames", () => {
  const SPEECH: SpeechFrame = {
    type: "speech",
    turn_id: "7",
    segments: [{ speech: "All green." }],
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  it("plays speech frames into one utterance the turn's render closes", () => {
    wire();
    socket.pushSpeech(SPEECH);
    socket.pushSpeech({ ...SPEECH, segments: [{ speech: "Every one." }] });

    expect(turnOutput.delta).toHaveBeenCalledWith("All green.\n", {
      turn_id: "7",
      event_name: "backend",
    });
    expect(turnOutput.delta).toHaveBeenCalledWith("Every one.\n", {
      turn_id: "7",
      event_name: "backend",
    });
    expect(turnOutput.end).not.toHaveBeenCalled();

    socket.pushRender({ ...RENDER, segments: [] });

    expect(turnOutput.end).toHaveBeenCalledOnce();
    expect(transcript).toEqual([
      { role: "assistant", text: "All green. Every one.", ts: expect.any(Number), turn_id: "7" },
    ]);
  });

  it.each([
    ["the client's", "7"],
    ["a backend-minted", "hermes-1"],
  ])("ends %s turn's open utterance on its turn_end, before the turn is forgotten", (_label, turnId) => {
    const ended = vi.spyOn(webSocketTurns, "ended");
    wire();
    socket.pushSpeech({ ...SPEECH, turn_id: turnId });
    socket.pushTurnEnd({ type: "turn_end", turn_id: turnId });

    expect(turnOutput.end).toHaveBeenCalledOnce();
    expect(turnOutput.end.mock.invocationCallOrder[0]).toBeLessThan(
      ended.mock.invocationCallOrder[0]!,
    );
    expect(transcript).toEqual([
      { role: "assistant", text: "All green.", ts: expect.any(Number), turn_id: turnId },
    ]);
  });

  it("leaves the open utterance alone on another turn's turn_end", () => {
    wire();
    socket.pushSpeech(SPEECH);
    socket.pushTurnEnd({ type: "turn_end", turn_id: "8" });

    expect(turnOutput.end).not.toHaveBeenCalled();
  });

  it.each([
    ["the client's", "7"],
    ["a backend-minted", "hermes-1"],
  ])("ends %s turn's open utterance when the socket leaves ready", (_label, turnId) => {
    wire();
    socket.pushSpeech({ ...SPEECH, turn_id: turnId });
    socket.pushState({ kind: "reconnecting", delay_ms: 1_000 });

    expect(turnOutput.end).toHaveBeenCalledOnce();
    expect(transcript).toHaveLength(1);
  });

  it("keeps the open utterance on a ready socket state", () => {
    wire();
    socket.pushSpeech(SPEECH);
    socket.pushState({ kind: "ready", chat_id: "yui-1", base_url: "http://127.0.0.1:8646" });

    expect(turnOutput.end).not.toHaveBeenCalled();
  });

  it("ends the open utterance once the frame wait passes with no frame of its turn", () => {
    vi.useFakeTimers();
    wire();
    socket.pushSpeech({ ...SPEECH, turn_id: "hermes-1" });
    vi.advanceTimersByTime(PRE_SPEECH_TIMEOUT_MS);

    expect(turnOutput.end).toHaveBeenCalledOnce();
  });

  it("drops a cut turn's open utterance: one transcript entry before the user's next, no end()", () => {
    wire();
    webSocketTurns.opened("7", "user.text_submitted");
    socket.pushSpeech(SPEECH);
    webSocketTurns.cut();
    // The user's own half of the turn that cut the reply.
    transcript.push({ role: "user", text: "Stop there.", ts: 1 });
    socket.pushRender({ ...RENDER, segments: [{ speech: "Want the list?" }] });

    expect(transcript).toEqual([
      { role: "assistant", text: "All green.", ts: expect.any(Number), turn_id: "7" },
      { role: "user", text: "Stop there.", ts: 1 },
    ]);
    expect(turnOutput.end).not.toHaveBeenCalled();
  });

  it("brings the thinking bridge down on the first speech frame, once", () => {
    wire();
    const onFirstRender = vi.fn();
    webSocketTurns.opened("7", "user.text_submitted");
    void webSocketTurns.awaitTurnEnd("7", { onFirstRender });
    socket.pushSpeech(SPEECH);

    expect(onFirstRender).toHaveBeenCalledOnce();

    socket.pushSpeech(SPEECH);
    socket.pushRender(RENDER);

    expect(onFirstRender).toHaveBeenCalledOnce();
  });

  it("leaves the reasoning as it is on a speech frame", () => {
    wire();
    socket.pushReasoning({ type: "reasoning", turn_id: "7", delta: "A" });
    socket.pushSpeech(SPEECH);

    expect(reasoning.get()).toEqual({ text: "A", live: true });
  });

  it("stops hearing cuts and the frame wait once disposed", () => {
    vi.useFakeTimers();
    const dispose = wire();
    webSocketTurns.opened("7", "user.text_submitted");
    socket.pushSpeech(SPEECH);
    dispose();
    webSocketTurns.cut();
    vi.advanceTimersByTime(PRE_SPEECH_TIMEOUT_MS);

    expect(transcript).toEqual([]);
    expect(turnOutput.end).not.toHaveBeenCalled();
  });
});

describe("wireWebSocketTransport — teardown through the shared turn feed", () => {
  function lightToolAndCycle(feed: TurnFeed, cycle: "websocket" | "stream"): void {
    webSocketTurns.opened("7", "user.text_submitted");
    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      state: "running",
      tool_id: "read_file",
    });
    if (cycle === "websocket")
      socket.pushReasoning({ type: "reasoning", turn_id: "7", delta: "A" });
    else feed.reasoning("stream:12", "S");
  }

  it.each([
    ["a WebSocket-owned cycle", "websocket", { text: "", live: false }],
    ["a stream-owned cycle", "stream", { text: "S", live: true }],
  ] as const)("the socket leaving ready idles the WebSocket tool and ends %s", (_label, cycle, expected) => {
    const feed = createTurnFeed({ onToolStatus: toolStatusSink, reasoning });
    wire(feed);
    lightToolAndCycle(feed, cycle);

    socket.pushState({ kind: "reconnecting", delay_ms: 1_000 });

    expect(toolStatusSink).toHaveBeenLastCalledWith({ state: "idle" });
    expect(reasoning.get()).toEqual(expected);
  });

  it.each([
    ["a WebSocket-owned cycle", "websocket", { text: "", live: false }],
    ["a stream-owned cycle", "stream", { text: "S", live: true }],
  ] as const)("dispose idles the WebSocket tool and ends %s", (_label, cycle, expected) => {
    const feed = createTurnFeed({ onToolStatus: toolStatusSink, reasoning });
    const dispose = wire(feed);
    lightToolAndCycle(feed, cycle);

    dispose();

    expect(toolStatusSink).toHaveBeenLastCalledWith({ state: "idle" });
    expect(reasoning.get()).toEqual(expected);
  });
});

describe("wireStopButton", () => {
  let sendStop: Mock<(turnIds: string[]) => boolean>;
  let onStopCb: (() => void) | null = null;

  function wireStop(withSocket = true): void {
    sendStop = vi.fn(() => true);
    onStopCb = null;
    wireStopButton({
      onStop(cb) {
        onStopCb = cb;
      },
      stopTurn: () => webSocketTurns.cut(),
      socket: withSocket ? { sendStop } : undefined,
      log,
    });
  }

  it("sends one stop naming exactly the turns outstanding", () => {
    webSocketTurns.opened("A", "user.text_submitted");
    webSocketTurns.opened("B", "user.text_submitted");
    wireStop();
    onStopCb?.();

    expect(sendStop).toHaveBeenCalledExactlyOnceWith(["A", "B"]);
    expect(log.info).toHaveBeenCalledExactlyOnceWith("websocket.stop", { count: 2 });
  });

  it("does not name a turn opened after the stop", () => {
    wireStop();
    webSocketTurns.opened("A", "user.text_submitted");
    onStopCb?.();
    webSocketTurns.opened("B", "user.text_submitted");
    onStopCb?.();

    expect(sendStop.mock.calls).toEqual([[["A"]], [["B"]]]);
  });

  it("sends nothing with no turn outstanding", () => {
    wireStop();
    onStopCb?.();

    expect(sendStop).not.toHaveBeenCalled();
    expect(log.info).not.toHaveBeenCalled();
  });

  it("without a socket still stops the turn and sends nothing", () => {
    wireStop(false);
    webSocketTurns.opened("A", "user.text_submitted");
    onStopCb?.();

    expect(webSocketTurns.isCut("A")).toBe(true);
    expect(log.info).not.toHaveBeenCalled();
  });
});

describe("wireWebSocketMode", () => {
  let connect: Mock<() => void>;
  let disconnect: Mock<() => void>;
  let chipCreate: Mock<() => void>;
  let chipDispose: Mock<() => void>;
  let endpoints: { chat_api?: string; chat_base_url: string };
  let endpointsSettings: ReturnType<typeof fakeMotionSettings>;
  let chatKeySettings: ReturnType<typeof fakeMotionSettings>;

  /** A suspension port a test can flip, like the page going under and coming back. */
  function hiddenPort(initial: boolean) {
    let hidden = initial;
    const subs = new Set<() => void>();
    return {
      get: () => hidden,
      subscribe: (cb: () => void) => {
        subs.add(cb);
        return () => {
          subs.delete(cb);
        };
      },
      hide() {
        hidden = true;
        for (const cb of [...subs]) cb();
      },
      show() {
        hidden = false;
        for (const cb of [...subs]) cb();
      },
    };
  }

  function wireMode(suspended?: { get(): boolean; subscribe(cb: () => void): () => void }) {
    return wireWebSocketMode({
      socket: { connect, disconnect },
      chip: { create: chipCreate, dispose: chipDispose },
      getEndpoints: () => endpoints as never,
      endpointsSettings,
      chatKeySettings,
      ...(suspended ? { suspended } : {}),
    });
  }

  beforeEach(() => {
    connect = vi.fn<() => void>();
    disconnect = vi.fn<() => void>();
    chipCreate = vi.fn<() => void>();
    chipDispose = vi.fn<() => void>();
    endpoints = { chat_api: "websocket", chat_base_url: "http://localhost:8646" };
    endpointsSettings = fakeMotionSettings();
    chatKeySettings = fakeMotionSettings();
  });

  it("connects straight away when the mode is websocket and an endpoint is set", () => {
    wireMode();
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("stays down in the other protocol modes", () => {
    endpoints.chat_api = "chat_completions";
    wireMode();

    expect(connect).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
  });

  it("stays down while the chat endpoint is empty", () => {
    endpoints.chat_base_url = "   ";
    wireMode();

    expect(connect).not.toHaveBeenCalled();
  });

  it("connects when the user switches into WebSocket mode", () => {
    endpoints.chat_api = "chat_completions";
    wireMode();

    endpoints.chat_api = "websocket";
    endpointsSettings.change();

    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("connects when the user fills in the endpoint afterwards", () => {
    endpoints.chat_base_url = "";
    wireMode();

    endpoints.chat_base_url = "http://localhost:8646";
    endpointsSettings.change();

    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("disconnects when the user leaves WebSocket mode", () => {
    wireMode();

    endpoints.chat_api = "chat_completions";
    endpointsSettings.change();

    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("reopens on the new endpoint when the URL is edited", () => {
    wireMode();

    endpoints.chat_base_url = "https://agent.example:9000";
    endpointsSettings.change();

    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it("reopens so the next attempt carries the edited key", () => {
    wireMode();
    chatKeySettings.change();

    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it("leaves the open socket alone when nothing about the connection changed", () => {
    wireMode();
    endpointsSettings.change();

    expect(disconnect).not.toHaveBeenCalled();
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("ignores a key edit while the mode is not websocket", () => {
    endpoints.chat_api = "chat_completions";
    wireMode();
    chatKeySettings.change();

    expect(connect).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
  });

  it("does not disconnect twice when the mode is left and left again", () => {
    wireMode();
    endpoints.chat_api = "chat_completions";
    endpointsSettings.change();
    endpointsSettings.change();

    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("creates the chip straight away when starting in WebSocket mode", () => {
    wireMode();
    expect(chipCreate).toHaveBeenCalledTimes(1);
  });

  it("never creates the chip in the other protocol modes", () => {
    endpoints.chat_api = "chat_completions";
    wireMode();

    expect(chipCreate).not.toHaveBeenCalled();
  });

  it("creates the chip even while the endpoint is unset", () => {
    endpoints.chat_base_url = "";
    wireMode();

    expect(chipCreate).toHaveBeenCalledTimes(1);
  });

  it("creates the chip when the user switches into WebSocket mode", () => {
    endpoints.chat_api = "chat_completions";
    wireMode();

    endpoints.chat_api = "websocket";
    endpointsSettings.change();

    expect(chipCreate).toHaveBeenCalledTimes(1);
    expect(chipDispose).not.toHaveBeenCalled();
  });

  it("disposes the chip when the user leaves WebSocket mode", () => {
    wireMode();

    endpoints.chat_api = "chat_completions";
    endpointsSettings.change();

    expect(chipDispose).toHaveBeenCalledTimes(1);
  });

  it("does not recreate the chip on an endpoint or key edit while staying in WebSocket mode", () => {
    wireMode();

    endpoints.chat_base_url = "https://agent.example:9000";
    endpointsSettings.change();
    chatKeySettings.change();

    expect(chipCreate).toHaveBeenCalledTimes(1);
    expect(chipDispose).not.toHaveBeenCalled();
  });

  it("disposes the chip on teardown while the mode is still websocket", () => {
    const dispose = wireMode();
    dispose();

    expect(chipDispose).toHaveBeenCalledTimes(1);
  });

  it("does not dispose the chip again on teardown once the mode already left websocket", () => {
    const dispose = wireMode();
    endpoints.chat_api = "chat_completions";
    endpointsSettings.change();
    dispose();

    expect(chipDispose).toHaveBeenCalledTimes(1);
  });

  it("drops both subscriptions on dispose", () => {
    wireMode()();

    expect(endpointsSettings.count()).toBe(0);
    expect(chatKeySettings.count()).toBe(0);
  });

  it("keeps the chip mounted while the page is hidden", () => {
    const dispose = wireMode(hiddenPort(true));

    expect(chipCreate).toHaveBeenCalledTimes(1);
    expect(chipDispose).not.toHaveBeenCalled();

    dispose();
    expect(chipDispose).toHaveBeenCalledTimes(1);
  });

  it("disconnects on hide and reconnects on show", () => {
    const port = hiddenPort(false);
    wireMode(port);

    port.hide();
    expect(disconnect).toHaveBeenCalledTimes(1);

    port.show();
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it("ignores an endpoint or key edit while hidden, then opens on the current target on show", () => {
    const port = hiddenPort(true);
    wireMode(port);

    endpoints.chat_base_url = "https://agent.example:9000";
    endpointsSettings.change();
    chatKeySettings.change();
    expect(connect).not.toHaveBeenCalled();

    port.show();
    expect(connect).toHaveBeenCalledTimes(1);
  });
});

describe("wireWebSocketTransport — hold gate", () => {
  it("plays a held unsolicited turn's tool_status, drops its reasoning, speech, render and error, and keeps turn_end usage", () => {
    let held = true;
    webSocketTurns = createWebSocketTurns({ isHeld: () => held });
    wire(turnFeed);

    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "hermes-1",
      tool_id: "web_search",
      state: "running",
    });
    socket.pushReasoning({ type: "reasoning", turn_id: "hermes-1", delta: "Thinking" });
    socket.pushSpeech({
      type: "speech",
      turn_id: "hermes-1",
      segments: [{ speech: "One." }],
    });
    socket.pushRender({ ...RENDER, turn_id: "hermes-1" });
    socket.pushError({ type: "error", turn_id: "hermes-1", message: "provider down" });

    expect(toolStatusSink.mock.calls).toEqual([[{ state: "running", tool_id: "web_search" }]]);
    expect(reasoning.get()).toEqual({ text: "", live: false });
    expect(turnOutput.delta).not.toHaveBeenCalled();
    expect(turnOutput.cueWithSpeech).not.toHaveBeenCalled();
    expect(transcript).toEqual([]);
    expect(records).toEqual([]);
    expect(log.info).not.toHaveBeenCalledWith("websocket.error", expect.anything());

    held = false;
    const usage: Usage = { input_tokens: 10, output_tokens: 5, total_tokens: 15 };
    socket.pushTurnEnd({ type: "turn_end", turn_id: "hermes-1", usage });
    expect(onUsage).toHaveBeenCalledExactlyOnceWith(usage);

    socket.pushRender({ ...RENDER, turn_id: "hermes-1" });
    expect(turnOutput.delta).toHaveBeenCalledWith("All green.\n", {
      turn_id: "hermes-1",
      event_name: "backend",
    });
    expect(records).toHaveLength(1);
  });

  it("abandons a held turn's live reasoning without closing its running tool", () => {
    const held = true;
    webSocketTurns = createWebSocketTurns({ isHeld: () => held });
    wire(turnFeed);

    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "hermes-1",
      tool_id: "web_search",
      state: "running",
    });
    turnFeed.reasoning("websocket:turn:hermes-1", "Thinking");
    socket.pushRender({ ...RENDER, turn_id: "hermes-1" });

    expect(reasoning.get()).toEqual({ text: "", live: false });
    expect(toolStatusSink.mock.calls).toEqual([[{ state: "running", tool_id: "web_search" }]]);
    expect(turnsOver).toEqual([]);
  });

  it("keeps an admitted unsolicited turn playing and settles the feed when a hold starts mid-turn", () => {
    let held = false;
    webSocketTurns = createWebSocketTurns({ isHeld: () => held });
    wire(turnFeed);

    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "hermes-2",
      tool_id: "web_search",
      state: "running",
    });
    socket.pushReasoning({ type: "reasoning", turn_id: "hermes-2", delta: "Thinking" });
    expect(reasoning.get()).toEqual({ text: "Thinking", live: true });

    held = true;
    socket.pushRender({ ...RENDER, turn_id: "hermes-2", reasoning: "Thinking" });
    socket.pushTurnEnd({ type: "turn_end", turn_id: "hermes-2" });

    expect(toolStatusSink).toHaveBeenCalledWith({ state: "running", tool_id: "web_search" });
    expect(reasoning.get()).toEqual({ text: "Thinking", live: false });
    expect(turnOutput.delta).toHaveBeenCalledWith("All green.\n", {
      turn_id: "hermes-2",
      event_name: "backend",
    });
    expect(records).toHaveLength(1);
  });

  it("never drops a client-opened turn while held", () => {
    webSocketTurns = createWebSocketTurns({ isHeld: () => true });
    webSocketTurns.opened("7", "user.text_submitted");
    wire(turnFeed);

    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      tool_id: "web_search",
      state: "running",
    });
    socket.pushReasoning({ type: "reasoning", turn_id: "7", delta: "Thinking" });
    expect(reasoning.get()).toEqual({ text: "Thinking", live: true });

    socket.pushSpeech({ type: "speech", turn_id: "7", segments: [{ speech: "One." }] });
    socket.pushRender({ ...RENDER, turn_id: "7", reasoning: "Thinking" });

    expect(toolStatusSink).toHaveBeenCalledWith({ state: "running", tool_id: "web_search" });
    expect(reasoning.get()).toEqual({ text: "Thinking", live: false });
    expect(turnOutput.delta).toHaveBeenNthCalledWith(1, "One.\n", {
      turn_id: "7",
      event_name: "user.text_submitted",
    });
    expect(turnOutput.delta).toHaveBeenNthCalledWith(2, "All green.\n", {
      turn_id: "7",
      event_name: "user.text_submitted",
    });
    expect(records).toHaveLength(1);
  });

  it("plays a marked render under an open user turn as a line of its own, and the user's turn goes on", () => {
    webSocketTurns = createWebSocketTurns({ isHeld: () => true });
    const turn = turnLog.begin(userEnv());
    const turn_id = String(turn.id);
    webSocketTurns.opened(turn_id, turn.trigger.event_name);
    const onFirstRender = vi.fn();
    void webSocketTurns.awaitTurnEnd(turn_id, { onFirstRender });
    const said: string[] = [];
    wire(turnFeed, [], {
      addressedTo: () => "natsume",
      signalHistory: { setSaid: (_id, text) => said.push(text) },
    });
    const reminder = (text: string): void =>
      socket.pushRender({ ...RENDER, turn_id, segments: [{ speech: `[TIME_SENSITIVE] ${text}` }] });
    socket.pushReasoning({ type: "reasoning", turn_id, delta: "Thinking" });

    reminder("It is 3.");
    expect([onFirstRender.mock.calls, turnLog.didSpeakText(), reasoning.get().live]).toEqual([
      [],
      false,
      true,
    ]);

    socket.pushSpeech({ type: "speech", turn_id, segments: [{ speech: "One moment." }] });
    reminder("Tea is ready.");
    socket.pushRender({ ...RENDER, turn_id });
    webSocketTurns.cut();
    reminder("It is 4.");
    socket.pushRender({ ...RENDER, turn_id });

    expect(turnOutput.delta.mock.calls.map(([text, id]) => [text, id.event_name])).toEqual([
      ["It is 3.\n", "backend.time_sensitive"],
      ["One moment.\n", "user.text_submitted"],
      ["Tea is ready.\n", "backend.time_sensitive"],
      ["All green.\n", "user.text_submitted"],
      ["It is 4.\n", "backend.time_sensitive"],
    ]);
    expect(turnOutput.end).toHaveBeenCalledTimes(5);
    // Only the turn's own reply is addressed to anyone and lands on its signal record.
    expect(transcript.map((entry) => [entry.text, entry.to])).toEqual([
      ["It is 3.", undefined],
      ["One moment.", "natsume"],
      ["Tea is ready.", undefined],
      ["All green.", "natsume"],
      ["It is 4.", undefined],
    ]);
    expect(said).toEqual(["One moment.", "All green."]);
  });

  it("a marked render under an open user turn waits while she is away, and that turn's reply does not", () => {
    let away = true;
    let onHold = (): void => {};
    webSocketTurns = createWebSocketTurns({ isSuspended: () => away });
    webSocketTurns.opened("7", "user.text_submitted");
    wire(turnFeed, [], {
      hold: {
        suspended: () => away,
        subscribe(cb) {
          onHold = cb;
          return () => {};
        },
      },
    });

    socket.pushRender({
      ...RENDER,
      turn_id: "7",
      segments: [{ speech: "[TIME_SENSITIVE] It is 3." }],
    });
    socket.pushRender({ ...RENDER, turn_id: "7" });
    away = false;
    onHold();

    expect(turnOutput.delta.mock.calls.map(([text, id]) => [text, id.event_name])).toEqual([
      ["All green.\n", "user.text_submitted"],
      ["It is 3.\n", "backend.time_sensitive"],
    ]);
  });

  it("drops an unsolicited error frame sampled while held and keeps the turn held when the hold clears", () => {
    let held = true;
    webSocketTurns = createWebSocketTurns({ isHeld: () => held });
    wire(turnFeed);

    socket.pushError({ type: "error", turn_id: "hermes-err", message: "provider down" });
    held = false;
    socket.pushRender({ ...RENDER, turn_id: "hermes-err" });

    expect(log.info).not.toHaveBeenCalledWith("websocket.error", expect.anything());
    expect(turnOutput.delta).not.toHaveBeenCalled();
    expect(records).toEqual([]);
  });

  it("runs a held unsolicited local-status tool_call and lights the status label and tool panels", async () => {
    let held = true;
    let finish: ((result: string) => void) | undefined;
    let report: (id: string) => void = () => {};
    const run: ClientTool = {
      name: "yui_run",
      definition: {
        type: "function",
        function: {
          name: "yui_run",
          description: "dummy",
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      },
      localStatus: true,
      panel: "terminal",
      execute: (_args, _signal, call) => {
        report = (id) => call?.status?.(id);
        report("look");
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
      waitMs: 2000,
    };
    webSocketTurns = createWebSocketTurns({ isHeld: () => held });
    wire(turnFeed, [run]);
    socket.pushToolCall({
      type: "tool_call",
      id: "c-held",
      turn_id: "hermes-tool",
      name: "yui_run",
      arguments: { code: "return 1" },
    });
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));

    held = false;
    socket.pushTurnEnd({ type: "turn_end", turn_id: "hermes-tool" });
    report("threads");
    finish?.("ok");

    await vi.waitFor(() =>
      expect(socket.sendToolResult).toHaveBeenCalledWith({
        type: "tool_result",
        id: "c-held",
        turn_id: "hermes-tool",
        result: "ok",
      }),
    );
    expect(toolStatusSink.mock.calls).toEqual([
      [{ state: "running", tool_id: "yui_run" }],
      [{ state: "running", tool_id: "look" }],
      [{ state: "running", tool_id: "threads" }],
      [{ state: "done", tool_id: "threads" }],
    ]);
    expect(activities).toEqual([
      { turn: "websocket:turn:hermes-tool", key: "id:c-held", state: "running", panel: "terminal" },
      { turn: "websocket:turn:hermes-tool", key: "id:c-held", state: "running", panel: "terminal" },
      { turn: "websocket:turn:hermes-tool", key: "id:c-held", state: "running", panel: "terminal" },
      { turn: "websocket:turn:hermes-tool", key: "id:c-held", state: "done", panel: "terminal" },
    ]);
  });

  it("refreshes an opened turn's frame wait on a suspended tool_status without lighting the tool sink", () => {
    webSocketTurns = createWebSocketTurns({ isSuspended: () => true });
    webSocketTurns.opened("7", "user.text_submitted");
    const onFrame = vi.fn();
    void webSocketTurns.awaitTurnEnd("7", { onFrame });
    wire(turnFeed);

    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "7",
      tool_id: "read_file",
      state: "running",
    });

    expect(onFrame).toHaveBeenCalledOnce();
    expect(toolStatusSink).not.toHaveBeenCalled();
    expect(activities).toEqual([]);
  });

  it("drops a tool_status frame while she is suspended and logs the drop", () => {
    webSocketTurns = createWebSocketTurns({ isSuspended: () => true });
    wire(turnFeed);

    socket.pushToolStatus({
      type: "tool_status",
      turn_id: "hermes-1",
      tool_id: "web_search",
      state: "running",
    });

    expect(toolStatusSink).not.toHaveBeenCalled();
    expect(activities).toEqual([]);
    expect(log.debug).toHaveBeenCalledWith("websocket.tool_status", {
      turn_id: "hermes-1",
      tool_id: "web_search",
      dropped: "suspended",
    });
  });

  it("keeps a local-status tool_call silent while she is suspended", async () => {
    let finish: ((result: string) => void) | undefined;
    const run: ClientTool = {
      name: "yui_run",
      definition: {
        type: "function",
        function: {
          name: "yui_run",
          description: "dummy",
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      },
      localStatus: true,
      panel: "terminal",
      execute: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
      waitMs: 2000,
    };
    webSocketTurns = createWebSocketTurns({ isSuspended: () => true });
    wire(turnFeed, [run]);
    socket.pushToolCall({
      type: "tool_call",
      id: "c-away",
      turn_id: "hermes-away",
      name: "yui_run",
      arguments: { code: "return 1" },
    });
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    finish?.("ok");

    await vi.waitFor(() =>
      expect(socket.sendToolResult).toHaveBeenCalledWith({
        type: "tool_result",
        id: "c-away",
        turn_id: "hermes-away",
        result: "ok",
      }),
    );
    expect(toolStatusSink).not.toHaveBeenCalled();
    expect(activities).toEqual([]);
  });

  it("clears held turn decisions on reset and when the socket leaves ready", () => {
    let held = true;
    webSocketTurns = createWebSocketTurns({ isHeld: () => held });
    wire(turnFeed);

    socket.pushReasoning({ type: "reasoning", turn_id: "hermes-r1", delta: "Held" });
    held = false;
    socket.pushReset();
    socket.pushRender({ ...RENDER, turn_id: "hermes-r1" });
    expect(turnOutput.delta).toHaveBeenLastCalledWith("All green.\n", {
      turn_id: "hermes-r1",
      event_name: "backend",
    });

    held = true;
    socket.pushReasoning({ type: "reasoning", turn_id: "hermes-r2", delta: "Held" });
    held = false;
    socket.pushState({ kind: "connecting" });
    socket.pushState({ kind: "ready", chat_id: "c-1", base_url: "ws://localhost:8646" });
    socket.pushRender({ ...RENDER, turn_id: "hermes-r2" });
    expect(turnOutput.delta).toHaveBeenLastCalledWith("All green.\n", {
      turn_id: "hermes-r2",
      event_name: "backend",
    });
    expect(records).toHaveLength(2);
  });

  it("clears held decisions on disposal", () => {
    let held = true;
    webSocketTurns = createWebSocketTurns({ isHeld: () => held });
    const dispose = wire(turnFeed);
    socket.pushRender({ ...RENDER, turn_id: "hermes-d1" });
    expect(turnOutput.delta).not.toHaveBeenCalled();

    dispose();
    held = false;
    wire(turnFeed);
    socket.pushRender({ ...RENDER, turn_id: "hermes-d1" });

    expect(turnOutput.delta).toHaveBeenCalledWith("All green.\n", {
      turn_id: "hermes-d1",
      event_name: "backend",
    });
  });

  it("keeps a queued local-status call silent when reset aborts it", async () => {
    let held = true;
    let finish: ((result: string) => void) | undefined;
    const blocking: ClientTool = {
      name: "block",
      definition: {
        type: "function",
        function: {
          name: "block",
          description: "dummy",
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      },
      execute: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
      waitMs: 2000,
    };
    const run: ClientTool = {
      name: "yui_run",
      definition: {
        type: "function",
        function: {
          name: "yui_run",
          description: "dummy",
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      },
      localStatus: true,
      panel: "terminal",
      execute: (_args, _signal, call) => {
        call?.status?.("look");
        return Promise.resolve("ok");
      },
      waitMs: 2000,
    };
    webSocketTurns = createWebSocketTurns({ isHeld: () => held });
    wire(turnFeed, [blocking, run]);
    socket.pushToolCall({
      type: "tool_call",
      id: "c-block",
      turn_id: "hermes-q",
      name: "block",
      arguments: {},
    });
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    socket.pushToolCall({
      type: "tool_call",
      id: "c-queued",
      turn_id: "hermes-q",
      name: "yui_run",
      arguments: { code: "return 1" },
    });
    held = false;
    socket.pushReset();
    finish?.("done");

    await vi.waitFor(() =>
      expect(socket.sendToolResult).toHaveBeenCalledWith({
        type: "tool_result",
        id: "c-queued",
        turn_id: "hermes-q",
        result: "ok",
      }),
    );
    expect(toolStatusSink).not.toHaveBeenCalledWith({ state: "running", tool_id: "look" });
    expect(toolStatusSink).not.toHaveBeenCalledWith({ state: "done", tool_id: "look" });
    expect(activities.some((activity) => activity.key === "id:c-queued")).toBe(false);
  });
});
