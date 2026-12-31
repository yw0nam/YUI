/**
 * tool-calls.test.ts — the WebSocket transport's tool-call consumer.
 *
 * It refuses what the client cannot run, drops duplicates, answers stops, and runs the rest one
 * at a time in arrival order, each answered with a tool_result on the same id.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "../../../logger";
import type { ClientTool } from "../tools/client-tools";
import { createClientToolRegistry } from "../tools/client-tools";
import { executeClientTool } from "../tools/execute";
import { stubYuiRunPorts } from "../tools/run/yui-run-test-ports";
import { createYuiRunTool } from "../tools/run/yui-run-tool";
import { createWebSocketToolCalls } from "./tool-calls";
import { WEBSOCKET_FRAME_MAX_BYTES } from "./websocket-client";
import type { ToolCallFrame } from "./websocket-frames";

function tool(
  name: string,
  execute: (args: Record<string, unknown>, signal?: AbortSignal) => Promise<string>,
): ClientTool {
  return {
    name,
    definition: {
      type: "function",
      function: {
        name,
        description: `dummy ${name}`,
        parameters: { type: "object", properties: {}, additionalProperties: false },
      },
    },
    execute,
    waitMs: 2000,
  };
}

function call(id: string, turnId: string, name: string): ToolCallFrame {
  return { type: "tool_call", id, turn_id: turnId, name, arguments: { action: "stand" } };
}

function harness(over: Partial<Parameters<typeof createWebSocketToolCalls>[0]> = {}) {
  const sent: unknown[] = [];
  const stopped = new Set<string>();
  const deps = {
    tools: createClientToolRegistry([
      tool("body_action", async () => "ok"),
      tool("look", async () => "{}"),
    ]),
    isTurnStopped: (turnId: string) => stopped.has(turnId),
    send: vi.fn((frame: unknown) => {
      sent.push(frame);
      return true;
    }),
    execute: (tool: ClientTool, args: Record<string, unknown>, signal?: AbortSignal) =>
      tool.execute(args, signal),
    getMaxTurnBytes: () => undefined,
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } as Logger,
    ...over,
  };
  return { ...deps, sent, stopped, calls: createWebSocketToolCalls(deps) };
}

/** Let the consumer's queue unwind. */
async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

describe("createWebSocketToolCalls", () => {
  it("answers an unknown name at once and runs nothing", async () => {
    const h = harness();
    h.calls.handle(call("c1", "t", "unknown_tool"));
    await flush();

    expect(h.sent).toEqual([
      { type: "tool_result", id: "c1", turn_id: "t", result: "error: unknown tool" },
    ]);
  });

  it("refuses a stopped turn at once and when the call starts running", async () => {
    const h = harness();
    h.stopped.add("t");
    h.calls.handle(call("c1", "t", "look"));
    await flush();
    expect(h.sent).toEqual([
      { type: "tool_result", id: "c1", turn_id: "t", result: "error: turn stopped" },
    ]);

    // A turn that is stopped while the call waits in the queue refuses when it starts.
    const release = { go: () => {} };
    const reached = new Promise<string>((r) => {
      release.go = () => r("late");
    });
    const h2 = harness({
      tools: createClientToolRegistry([tool("look", () => reached)]),
    });
    h2.calls.handle(call("c2", "t2", "look"));
    await flush();
    h2.calls.handle(call("c3", "t2", "look"));
    h2.stopped.add("t2");
    release.go();
    await flush();
    expect(h2.sent).toEqual([
      { type: "tool_result", id: "c2", turn_id: "t2", result: "late" },
      { type: "tool_result", id: "c3", turn_id: "t2", result: "error: turn stopped" },
    ]);
  });

  it("drops a duplicate id among the queued and running without answering it", async () => {
    const release = { go: () => {} };
    const gate = new Promise<string>((r) => {
      release.go = () => r("ok");
    });
    const h = harness({ tools: createClientToolRegistry([tool("look", () => gate)]) });
    h.calls.handle(call("c1", "t", "look"));
    await flush();
    h.calls.handle(call("c1", "t", "look"));
    await flush();
    release.go();
    await flush();

    expect(h.sent).toEqual([{ type: "tool_result", id: "c1", turn_id: "t", result: "ok" }]);
    expect(h.log.warn).toHaveBeenCalledWith("tool_call_duplicate", { id: "c1", name: "look" });
  });

  it("runs a call with its frame's id and turn id", async () => {
    const execute = vi.fn(async () => "ok");
    const h = harness({ execute });
    h.calls.handle(call("c1", "t9", "look"));
    await flush();

    expect(execute).toHaveBeenCalledWith(
      h.tools.get("look"),
      { action: "stand" },
      expect.any(AbortSignal),
      "c1",
      "t9",
      undefined,
    );
  });

  it("runs one call at a time in arrival order", async () => {
    const order: string[] = [];
    let release!: (result: string) => void;
    const first = new Promise<string>((r) => {
      release = r;
    });
    const h = harness({
      tools: createClientToolRegistry([
        tool("body_action", () => {
          order.push("c1");
          return first;
        }),
        tool("look", () => {
          order.push("c2");
          return Promise.resolve("{}");
        }),
      ]),
    });

    h.calls.handle(call("c1", "t", "body_action"));
    h.calls.handle(call("c2", "t", "look"));
    await flush();
    expect(order).toEqual(["c1"]);

    release("ok");
    await flush();
    expect(order).toEqual(["c1", "c2"]);

    expect(h.sent.map((frame) => (frame as { id: string }).id)).toEqual(["c1", "c2"]);
  });

  it("logs and drops a result the sink cannot send", async () => {
    const h = harness({ send: vi.fn(() => false) });
    h.calls.handle(call("c1", "t", "look"));
    await flush();

    expect(h.sent).toEqual([]);
    expect(h.log.warn).toHaveBeenCalledWith("tool_result_send_failed", { id: "c1", name: "look" });
  });

  it("keeps answering after a call whose send throws", async () => {
    const sent: unknown[] = [];
    const send = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("socket gone");
      })
      .mockImplementation((frame: unknown) => {
        sent.push(frame);
        return true;
      });
    const h = harness({ send });
    h.calls.handle(call("c1", "t", "look"));
    h.calls.handle(call("c2", "t", "look"));
    await flush();

    expect(sent).toEqual([{ type: "tool_result", id: "c2", turn_id: "t", result: "{}" }]);
    expect(h.log.warn).toHaveBeenCalledWith("tool_call_failed", {
      id: "c1",
      name: "look",
      error: "Error: socket gone",
    });
  });

  it("answers error: result too large for a result past the frame cap, counted in bytes", async () => {
    // Three bytes a character: under the cap in characters, over it in bytes.
    const big = "あ".repeat(Math.ceil(WEBSOCKET_FRAME_MAX_BYTES / 3));
    const h = harness({ tools: createClientToolRegistry([tool("look", async () => big)]) });
    h.calls.handle(call("c1", "t", "look"));
    await flush();

    expect(h.sent).toEqual([
      { type: "tool_result", id: "c1", turn_id: "t", result: "error: result too large" },
    ]);
  });
});

describe("WebSocket image results", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** Platform codec stand-in: the real fitter decodes a BITMAP and re-encodes through a canvas. */
  function stubCodec(jpeg: () => string) {
    const size = { width: 0, height: 0 };
    const canvas = {
      get width() {
        return size.width;
      },
      set width(value: number) {
        size.width = value;
      },
      get height() {
        return size.height;
      },
      set height(value: number) {
        size.height = value;
      },
      getContext: () => ({ drawImage() {} }),
      toDataURL: () => jpeg(),
    };
    const createImageBitmap = vi.fn(async () => ({ width: 1000, height: 1000, close: vi.fn() }));
    vi.stubGlobal("createImageBitmap", createImageBitmap);
    vi.stubGlobal("document", {
      createElement: (tag: string) => {
        if (tag !== "canvas") throw new Error(`unexpected element ${tag}`);
        return canvas;
      },
    });
    return { createImageBitmap, size };
  }

  /** A codec that only yields a frame-larger-than-cap image, so the fitter cannot shrink it. */
  const oversizedJpeg = () => `data:image/jpeg;base64,${"J".repeat(WEBSOCKET_FRAME_MAX_BYTES)}`;

  async function imageResult(text: string, images: string[], cap?: number, id = "c1") {
    const screen = { ...tool("look", async () => ""), execute: async () => ({ text, images }) };
    const h = harness({ tools: createClientToolRegistry([screen]), getMaxTurnBytes: () => cap });
    h.calls.handle(call(id, "t", "look"));
    await flush();
    return h.sent[0];
  }
  it("sends images above the text cap under the advertised turn cap", async () => {
    const images = [`data:image/jpeg;base64,${"a".repeat(WEBSOCKET_FRAME_MAX_BYTES)}`];
    expect(await imageResult("screen", images, WEBSOCKET_FRAME_MAX_BYTES * 2)).toEqual({
      type: "tool_result",
      id: "c1",
      turn_id: "t",
      result: "screen",
      images,
    });
  });
  it("uses the turn fitter and sends its fitted images within the serialized budget", async () => {
    const images = [`data:image/jpeg;base64,${"a".repeat(1000)}`];
    const fitted = "data:image/jpeg;base64,Q";
    const codec = stubCodec(() => fitted);

    const frame = await imageResult("화면", images, 150, "識別子");

    // The real fitter re-encoded the over-budget image down to the deterministic codec output.
    expect(codec.createImageBitmap).toHaveBeenCalledTimes(1);
    expect(frame).toEqual({
      type: "tool_result",
      id: "識別子",
      turn_id: "t",
      result: "화면",
      images: [fitted],
    });
    expect(new TextEncoder().encode(JSON.stringify(frame)).length).toBeLessThanOrEqual(150);
  });
  it("removes images and returns a small error when the fitter cannot fit", async () => {
    stubCodec(oversizedJpeg);
    expect(await imageResult("screen", ["a".repeat(1000)], 100)).toEqual({
      type: "tool_result",
      id: "c1",
      turn_id: "t",
      result: "error: result too large",
    });
  });
  it("uses the text cap when no turn cap is advertised", async () => {
    stubCodec(oversizedJpeg);
    expect(await imageResult("screen", ["a".repeat(WEBSOCKET_FRAME_MAX_BYTES)])).toEqual({
      type: "tool_result",
      id: "c1",
      turn_id: "t",
      result: "error: result too large",
    });
  });
  it("counts UTF-8 ids and text against the final image frame size", async () => {
    expect(
      await imageResult("한".repeat(30), ["data:image/jpeg;base64,YQ=="], 150, "識別子"),
    ).toEqual({
      type: "tool_result",
      id: "識別子",
      turn_id: "t",
      result: "error: result too large",
    });
  });
  it("keeps text-only results under 256 KiB even with a larger turn cap", async () => {
    const h = harness({
      tools: createClientToolRegistry([
        tool("look", async () => "a".repeat(WEBSOCKET_FRAME_MAX_BYTES)),
      ]),
      getMaxTurnBytes: () => WEBSOCKET_FRAME_MAX_BYTES * 2,
    });
    h.calls.handle(call("c1", "t", "look"));
    await flush();
    expect(h.sent).toEqual([
      { type: "tool_result", id: "c1", turn_id: "t", result: "error: result too large" },
    ]);
  });
});

describe("createWebSocketToolCalls — abort", () => {
  it("aborts the signal of each held call of a named turn, running or queued", async () => {
    const signals = new Map<string, AbortSignal>();
    const untilAborted = (args: Record<string, unknown>, signal?: AbortSignal) => {
      signals.set(String(args.id), signal!);
      if (signal?.aborted) return Promise.resolve("cancelled: nothing ran");
      return new Promise<string>((resolve) =>
        signal?.addEventListener("abort", () => resolve("cancelled: nothing ran")),
      );
    };
    const h = harness({ tools: createClientToolRegistry([tool("look", untilAborted)]) });
    const frame = (id: string, turnId: string): ToolCallFrame => ({
      type: "tool_call",
      id,
      turn_id: turnId,
      name: "look",
      arguments: { id },
    });
    h.calls.handle(frame("c1", "t1"));
    h.calls.handle(frame("c2", "t1"));
    h.calls.handle(frame("c3", "t2"));
    await flush();

    h.calls.abort(["t1"]);
    await flush();
    expect(signals.get("c1")?.aborted).toBe(true);
    expect(signals.get("c2")?.aborted).toBe(true);
    expect(signals.get("c3")?.aborted).toBe(false);

    h.calls.abort();
    await flush();
    expect(signals.get("c3")?.aborted).toBe(true);
    expect(h.sent.map((sent) => (sent as { id: string }).id)).toEqual(["c1", "c2", "c3"]);
  });
});

describe("createWebSocketToolCalls — local status", () => {
  it("reports running and the terminal state of a tool that shows its own status, by call id", async () => {
    const onStatus = vi.fn();
    const pluginCall: ClientTool = {
      ...tool("yui_run", async () => "error: the script failed"),
      localStatus: true,
    };
    const h = harness({
      tools: createClientToolRegistry([pluginCall, tool("look", async () => "{}")]),
      onStatus,
    });
    h.calls.handle({
      type: "tool_call",
      id: "c1",
      turn_id: "t",
      name: "yui_run",
      arguments: { code: "return 1" },
    });
    h.calls.handle(call("c2", "t", "look"));
    await flush();

    expect(onStatus.mock.calls).toEqual([
      ["c1", "running", "yui_run", "t", undefined],
      ["c1", "failed", "yui_run", "t", undefined],
    ]);
  });

  function reportingTool(localStatus: boolean) {
    const gate = { report: (_id: string) => {}, open: (_result: string) => {} };
    const run: ClientTool = {
      ...tool("yui_run", async () => ""),
      ...(localStatus ? { localStatus: true as const } : {}),
      execute: (_args, _signal, call) => {
        gate.report = (id) => call?.status?.(id);
        gate.report("look");
        return new Promise((resolve) => {
          gate.open = resolve;
        });
      },
    };
    return { run, gate };
  }

  it("reports each id a tool that shows its own status names while it runs, and none after it settles", async () => {
    const onStatus = vi.fn();
    const { run, gate } = reportingTool(true);
    const h = harness({
      tools: createClientToolRegistry([run]),
      execute: executeClientTool,
      onStatus,
    });
    h.calls.handle({ type: "tool_call", id: "c1", turn_id: "t", name: "yui_run", arguments: {} });
    await flush();

    expect(onStatus.mock.calls).toEqual([
      ["c1", "running", "yui_run", "t", undefined],
      ["c1", "running", "look", "t", undefined],
    ]);

    gate.open("ok");
    await vi.waitFor(() => expect(h.sent).toHaveLength(1));
    gate.report("threads");

    expect(onStatus.mock.calls.slice(2)).toEqual([["c1", "done", "look", "t", undefined]]);
  });

  it("hands no report of a tool whose status the backend shows to onStatus", async () => {
    const onStatus = vi.fn();
    const { run, gate } = reportingTool(false);
    const h = harness({
      tools: createClientToolRegistry([run]),
      execute: executeClientTool,
      onStatus,
    });
    h.calls.handle({ type: "tool_call", id: "c1", turn_id: "t", name: "yui_run", arguments: {} });
    await flush();
    gate.open("ok");
    await vi.waitFor(() => expect(h.sent).toHaveLength(1));

    expect(onStatus).not.toHaveBeenCalled();
  });
});

describe("WebSocket yui_run", () => {
  it("answers the call with the script's JSON result", async () => {
    const h = harness({ tools: createClientToolRegistry([createYuiRunTool(stubYuiRunPorts())]) });
    h.calls.handle({
      type: "tool_call",
      id: "c1",
      turn_id: "t",
      name: "yui_run",
      arguments: { code: "return 1+1" },
    });

    await vi.waitFor(() => expect(h.sent).toHaveLength(1));
    expect(h.sent).toEqual([
      {
        type: "tool_result",
        id: "c1",
        turn_id: "t",
        result: '{"status":"completed","result":2,"logs":[]}',
      },
    ]);
  });
});
