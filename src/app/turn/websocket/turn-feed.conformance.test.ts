/**
 * turn-feed.conformance.test.ts — one logical reply, routed through either transport, reaches
 * the same tool sink and drives the same reasoning-store states. Owners are transport
 * correlation and are not compared.
 */

import { describe, expect, it, vi } from "vitest";
import type { ToolStatus } from "../../../contract";

import {
  CONFIG,
  completedEvent,
  createTestBackendCaller as createBackendCaller,
  createScriptedStream,
  makeLogger,
  makeTurnOutput,
  reasoningEvent,
  toolStatusEvent,
  turnOf,
  userEnv,
} from "../../../dispatcher/test-helpers";
import { createTurnFeed } from "../../../dispatcher/turn/turn-feed";
import { createWebSocketTurns } from "../../../dispatcher/turn/websocket-turn";
import { createDelegationsStore } from "../../../io/bridge/delegations/delegations-store";
import {
  createReasoningStore,
  type ReasoningState,
} from "../../../io/bridge/reasoning/reasoning-store";
import { createClientToolRegistry } from "../../../io/chat/tools/client-tools";
import type {
  ReasoningFrame,
  RenderFrame,
  ToolStatusFrame,
} from "../../../io/chat/websocket/websocket-frames";
import { wireWebSocketTransport } from "./wire-websocket";

const RUNNING: ToolStatus = { state: "running", tool_id: "web_search" };
const DONE: ToolStatus = { state: "done", tool_id: "web_search" };

interface Run {
  tool: ToolStatus[];
  states: ReasoningState[];
}

async function runStream(): Promise<Run> {
  const tool: ToolStatus[] = [];
  const states: ReasoningState[] = [];
  const store = createReasoningStore();
  store.subscribe((s) => states.push(s));
  const script = createScriptedStream();
  script.events = [
    toolStatusEvent(RUNNING),
    reasoningEvent("weighing"),
    toolStatusEvent(DONE),
    reasoningEvent(" the odds"),
    completedEvent({ speech_text: "So." }),
  ];
  const caller = createBackendCaller({
    config: CONFIG,
    renderer: { applyDirective: vi.fn() } as never,
    getApiKey: async () => "k",
    getFetch: async () => undefined,
    stream: script.stream,
    turnOutput: makeTurnOutput(),
    turnFeed: createTurnFeed({ onToolStatus: (s) => tool.push(s), reasoning: store }),
    logger: makeLogger(),
  });
  await caller.call(turnOf(userEnv()));
  return { tool, states };
}

function runWebSocket(): Run {
  const tool: ToolStatus[] = [];
  const states: ReasoningState[] = [];
  const store = createReasoningStore();
  store.subscribe((s) => states.push(s));
  let onRender: ((frame: RenderFrame) => void) | null = null;
  let onReasoning: ((frame: ReasoningFrame) => void) | null = null;
  let onToolStatus: ((frame: ToolStatusFrame) => void) | null = null;
  wireWebSocketTransport({
    tools: createClientToolRegistry([]),
    socket: {
      onRender(cb) {
        onRender = cb;
        return () => {};
      },
      onSpeech: () => () => {},
      onTurnEnd: () => () => {},
      onToolStatus(cb) {
        onToolStatus = cb;
        return () => {};
      },
      onToolCall: () => () => {},
      onError: () => () => {},
      onReset: () => () => {},
      sendToolResult: () => false,
      getMaxTurnBytes: () => undefined,
      onDelegations: () => () => {},
      onReasoning(cb) {
        onReasoning = cb;
        return () => {};
      },
      onState: () => () => {},
    },
    turnOutput: makeTurnOutput(),
    webSocketTurns: createWebSocketTurns(),
    hold: { suspended: () => false, subscribe: () => () => {} },
    delegations: createDelegationsStore(),
    delegationHistory: { merge: () => {} },
    turnFeed: createTurnFeed({ onToolStatus: (s) => tool.push(s), reasoning: store }),
    appendTurnRecord: () => {},
    appendTranscript: () => {},
    reportSpokeText: () => {},
    onUsage: () => {},
    log: makeLogger(),
  });
  onToolStatus!({
    type: "tool_status",
    turn_id: "hermes-1",
    state: "running",
    tool_id: "web_search",
  });
  onReasoning!({ type: "reasoning", turn_id: "hermes-1", delta: "weighing" });
  onToolStatus!({ type: "tool_status", turn_id: "hermes-1", state: "done", tool_id: "web_search" });
  onReasoning!({ type: "reasoning", turn_id: "hermes-1", delta: " the odds" });
  onRender!({
    type: "render",
    turn_id: "hermes-1",
    source: "hermes",
    segments: [{ speech: "So." }],
  });
  return { tool, states };
}

describe("turn-feed conformance", () => {
  it("the same logical reply reaches the same sinks through either transport", async () => {
    const stream = await runStream();
    const webSocket = runWebSocket();

    expect(stream.tool).toEqual([RUNNING, DONE]);
    expect(stream.states.at(-1)).toEqual({ text: "weighing the odds", live: false });
    expect(webSocket.tool).toEqual(stream.tool);
    expect(webSocket.states).toEqual(stream.states);
  });
});
