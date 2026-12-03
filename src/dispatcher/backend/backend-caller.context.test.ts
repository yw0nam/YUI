/**
 * backend-caller.context.test.ts — input context assembly (package_context, ports, client_context envelope, agent settings).
 *
 * Split from backend-caller.test.ts. Shared stateless fixtures live in ./test-helpers.ts; the
 * chat stream is injected per caller from the shared scripted fixture (BackendCallerDeps.stream).
 */

import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { InputContext, PreviousTurn, ToolStatus, Usage } from "../../contract";
import { createReasoningStore } from "../../io/bridge/reasoning/reasoning-store";
import type { PushTurnFrame } from "../../io/chat/push/push-frames";
import { buildScreenshotBlock } from "../../io/window/capture/screenshot-context";
import type { Logger } from "../../logger";
import type { BusEnvelope } from "../core/event-bus";
import {
  CONFIG,
  clientContextTextOf,
  completedEvent,
  createTestBackendCaller as createBackendCaller,
  createScriptedStream,
  deltaEvent,
  makeLogger,
  makeTurnOutput,
  turnOf,
  userEnv,
} from "../test-helpers";
import { createPushTurns } from "../turn/push-turn";
import { createTurnFeed } from "../turn/turn-feed";
import type { BackendCaller } from "./backend-caller";

const script = createScriptedStream();
let applyDirective: ReturnType<typeof vi.fn>;
let turnOutput: ReturnType<typeof makeTurnOutput>;
let toolStatusSink: Mock<(status: ToolStatus) => void>;
let usageSink: Mock<(usage: Usage) => void>;
let caller: BackendCaller;
let logger: Logger;

beforeEach(() => {
  script.reset();
  applyDirective = vi.fn();
  turnOutput = makeTurnOutput();
  toolStatusSink = vi.fn();
  usageSink = vi.fn();
  logger = makeLogger();
  caller = createBackendCaller({
    config: CONFIG,
    renderer: { applyDirective } as never,
    getApiKey: async () => "k",
    getFetch: async () => undefined,
    stream: script.stream,
    turnOutput,
    turnFeed: createTurnFeed({ onToolStatus: toolStatusSink, reasoning: createReasoningStore() }),
    onUsage: usageSink,
    logger,
  });
});

describe("backend_caller — B1 package_context (contract §4 InputContext)", () => {
  it("builds InputContext with user_text + env.timestamp + env.timezone and passes it to streamChat", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    await caller.call(turnOf(userEnv("오늘 일정?")));
    expect(script.spy).toHaveBeenCalledTimes(1);
    const [cfg, request] = script.spy.mock.calls[0];
    expect(cfg).toEqual(CONFIG);
    // input must be an array carrying the user text (OpenAI Responses input shape).
    const json = JSON.stringify(request.input);
    expect(json).toContain("오늘 일정?");
  });

  it("passes apiKey + fetch from the injected resolvers to streamChat opts", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    await caller.call(turnOf(userEnv()));
    const [, , opts] = script.spy.mock.calls[0];
    expect(opts.apiKey).toBe("k");
    expect("fetch" in opts).toBe(true);
  });

  it("threads an AbortSignal through the request", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    await caller.call(turnOf(userEnv()));
    const [, request] = script.spy.mock.calls[0];
    expect(request.signal).toBeInstanceOf(AbortSignal);
  });

  it("env.timestamp is a local ISO 8601 string with timezone offset representing the same instant as env.ts", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    const TS = 1_717_000_000_000;
    await caller.call(turnOf(userEnv("now?")));
    const [, request] = script.spy.mock.calls[0];
    const items = request.input as Array<{ role: string; content: string }>;
    const user = items.find((m) => m.role === "user")!;
    const text = clientContextTextOf(user.content);
    const ts = /^time: (\S+) \(/m.exec(text)![1]!;
    // local wall-clock form with explicit ±HH:MM offset (not UTC "…Z").
    expect(ts).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
    // combined with its offset it must denote the same instant as env.ts.
    expect(new Date(ts).getTime()).toBe(TS);
  });
});

describe("backend_caller — sent history", () => {
  it("appends history only after a confirmed successful turn", async () => {
    const contextHistory = { append: vi.fn() };
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      contextHistory,
    });

    script.events = [];
    await caller.call(turnOf(userEnv()));
    expect(contextHistory.append).not.toHaveBeenCalled();

    script.events = [completedEvent({ speech_text: "" })];
    await caller.call(turnOf(userEnv()));
    expect(contextHistory.append).toHaveBeenCalledOnce();
    expect(contextHistory.append).toHaveBeenCalledWith(
      expect.objectContaining({
        event_name: "user.text_submitted",
        trigger_kind: "user",
        client_context: expect.objectContaining({
          env: expect.not.objectContaining({ active_window_title: expect.anything() }),
        }),
      }),
    );
  });
});

describe("backend_caller — guide turn", () => {
  it("contextHistory and the turn record hold the key, never the doc body; the transcript entry keeps the key", async () => {
    const contextHistory = { append: vi.fn() };
    const appendTurnRecord = vi.fn();
    const transcript = {
      append: vi.fn(),
      entriesAfterLastBoundary: () => [],
      sessionToken: () => "s",
    };
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      contextHistory,
      appendTurnRecord,
      transcript,
    });
    const env = {
      ...userEnv("YUI 조작법 알려줘"),
      payload: { text: "YUI 조작법 알려줘", guide: "controls" },
    };

    script.events = [completedEvent({ speech_text: "hi" })];
    await caller.call(turnOf(env));

    const [, request] = script.spy.mock.calls[0];
    expect(JSON.stringify(request)).toContain("for the controls guide");
    expect(JSON.stringify(request)).not.toContain("# Controls");
    expect(contextHistory.append.mock.calls[0][0].client_context.trigger.guide).toBe("controls");
    expect(JSON.stringify(contextHistory.append.mock.calls)).not.toContain("# Controls");
    expect(JSON.stringify(appendTurnRecord.mock.calls)).not.toContain("# Controls");
    expect(transcript.append).toHaveBeenCalledWith(
      expect.objectContaining({ role: "user", text: "YUI 조작법 알려줘", guide: "controls" }),
    );
  });
});

describe("backend_caller — turn record log", () => {
  it("appends one turn record per outcome, with spoke_text reflecting whether speech_text was non-empty", async () => {
    const appendTurnRecord = vi.fn();
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      appendTurnRecord,
    });

    script.events = [completedEvent({ speech_text: "hi" })];
    await caller.call(turnOf(userEnv("안녕")));
    expect(appendTurnRecord).toHaveBeenCalledOnce();
    expect(appendTurnRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "turn",
        event_name: "user.text_submitted",
        trigger_kind: "user",
        spoke_text: true,
      }),
    );

    appendTurnRecord.mockClear();
    script.events = [completedEvent({ speech_text: "" })];
    await caller.call(turnOf(userEnv("조용히")));
    expect(appendTurnRecord).toHaveBeenCalledOnce();
    expect(appendTurnRecord).toHaveBeenCalledWith(
      expect.objectContaining({ type: "turn", spoke_text: false }),
    );
  });

  it("streaming path (delta drove speech, completed carries empty speech_text) → spoke_text: true", async () => {
    const appendTurnRecord = vi.fn();
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      turnOutput,
      appendTurnRecord,
    });

    script.events = [deltaEvent("안녕"), completedEvent({ speech_text: "" })];
    await caller.call(turnOf(userEnv("안녕")));
    expect(appendTurnRecord).toHaveBeenCalledOnce();
    expect(appendTurnRecord).toHaveBeenCalledWith(
      expect.objectContaining({ type: "turn", spoke_text: true }),
    );
  });

  it("does not append a turn record for a dropped/unparsed turn (no completed envelope)", async () => {
    const appendTurnRecord = vi.fn();
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      appendTurnRecord,
    });

    script.events = [];
    const outcome = await caller.call(turnOf(userEnv()));
    expect(outcome).toBe("parse_error");
    expect(appendTurnRecord).not.toHaveBeenCalled();
  });

  it("a throwing appendTurnRecord is swallowed — the turn still completes 'ok'", async () => {
    const appendTurnRecord = vi.fn(() => {
      throw new Error("disk full");
    });
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      appendTurnRecord,
    });

    script.events = [completedEvent({ speech_text: "hi" })];
    const outcome = await caller.call(turnOf(userEnv("안녕")));
    expect(outcome).toBe("ok");
    expect(appendTurnRecord).toHaveBeenCalledOnce();
  });
});

describe("backend_caller — screenshot port", () => {
  const SCREENSHOT: NonNullable<InputContext["screenshot"]> = {
    enabled: true,
    source: { kind: "monitor", index: 0 },
    data_url: "data:image/png;base64,AAA",
  };

  /** find the user message in the input passed to streamChat. */
  function userMessageOf(input: unknown): { role: string; content: unknown } {
    const items = input as Array<{ role: string; content: unknown }>;
    return items.find((m) => m.role === "user")!;
  }

  it("getScreenshot block → user content is array with input_text + input_image (data_url)", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      turnOutput,
      contextProviders: { getScreenshot: async () => SCREENSHOT },
    });
    await caller.call(turnOf(userEnv("이 화면 뭐야?")));
    const [, request] = script.spy.mock.calls[0];
    const content = userMessageOf(request.input).content as Array<Record<string, unknown>>;
    expect(Array.isArray(content)).toBe(true);
    const textPart = content.find((p) => p.type === "input_text");
    expect(textPart?.text).toContain("이 화면 뭐야?");
    const imagePart = content.find((p) => p.type === "input_image");
    expect(imagePart?.image_url).toBe("data:image/png;base64,AAA");
  });

  it("a blocked capture reaches the request as the stated reason and no image", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    const blocked = buildScreenshotBlock(
      {
        enabled: true,
        allowRequests: false,
        source: { kind: "monitor", index: 0, label: "Built-in Retina Display" },
      },
      "blocked",
    );
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      turnOutput,
      contextProviders: { getScreenshot: async () => blocked },
    });
    await caller.call(turnOf(userEnv("이 화면 뭐야?")));
    const [, request] = script.spy.mock.calls[0];
    const content = userMessageOf(request.input).content;
    expect(typeof content).toBe("string");
    expect(clientContextTextOf(content as string)).toContain(
      "screenshot source: monitor 0 (Built-in Retina Display) (not attached: the macOS Screen Recording permission is off)",
    );
    expect(JSON.stringify(request.input)).not.toContain("input_image");
  });

  it("getScreenshot omitted → user content is a plain string (unchanged)", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    await caller.call(turnOf(userEnv("그냥 텍스트")));
    const [, request] = script.spy.mock.calls[0];
    expect(userMessageOf(request.input).content).toContain("그냥 텍스트");
  });

  it("getScreenshot rejects → turn still proceeds without an image (reaches streamChat)", async () => {
    script.events = [completedEvent({ speech_text: "hi" })];
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      turnOutput,
      contextProviders: {
        getScreenshot: async () => {
          throw new Error("capture failed");
        },
      },
    });
    const res = await caller.call(turnOf(userEnv("캡처 실패")));
    expect(res).toBe("ok");
    expect(script.spy).toHaveBeenCalledTimes(1);
    const [, request] = script.spy.mock.calls[0];
    expect(userMessageOf(request.input).content).toContain("캡처 실패");
  });
});

describe("backend_caller — user_images (chat attachments)", () => {
  const IMG_A = "data:image/png;base64,AAA";
  const IMG_B = "data:image/jpeg;base64,BBB";

  /** find the user message in the input passed to streamChat. */
  function userMessageOf(input: unknown): { role: string; content: unknown } {
    const items = input as Array<{ role: string; content: unknown }>;
    return items.find((m) => m.role === "user")!;
  }

  /** the input_text part of the user message passed to streamChat. */
  function userTextPartOf(input: unknown): string {
    const content = userMessageOf(input).content as Array<Record<string, unknown>>;
    return content.find((p) => p.type === "input_text")!.text as string;
  }

  function imgEnv(text: string, images: string[]): BusEnvelope {
    return { ...userEnv(text), payload: { text, images } };
  }

  it("payload.images → user content carries one input_image part per image + input_text", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    await caller.call(turnOf(imgEnv("이거 봐", [IMG_A, IMG_B])));
    const [, request] = script.spy.mock.calls[0];
    const content = userMessageOf(request.input).content as Array<Record<string, unknown>>;
    expect(Array.isArray(content)).toBe(true);
    expect(content.find((p) => p.type === "input_text")?.text).toContain("이거 봐");
    const images = content.filter((p) => p.type === "input_image");
    expect(images.map((p) => p.image_url)).toEqual([IMG_A, IMG_B]);
  });

  it("image data URLs are absent from the client_context block", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    await caller.call(turnOf(imgEnv("이거 봐", [IMG_A, IMG_B])));
    const [, request] = script.spy.mock.calls[0];
    const text = clientContextTextOf(userTextPartOf(request.input));
    expect(text).not.toContain(IMG_A);
    expect(text).not.toContain(IMG_B);
  });

  it("screenshot + user_images together → screenshot part AND all user image parts present", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    const SHOT = "data:image/png;base64,SHOT";
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      turnOutput,
      contextProviders: {
        getScreenshot: async () => ({
          enabled: true,
          source: { kind: "monitor", index: 0 },
          data_url: SHOT,
        }),
      },
    });
    await caller.call(turnOf(imgEnv("둘 다", [IMG_A, IMG_B])));
    const [, request] = script.spy.mock.calls[0];
    const content = userMessageOf(request.input).content as Array<Record<string, unknown>>;
    const urls = content.filter((p) => p.type === "input_image").map((p) => p.image_url);
    expect(urls).toEqual([SHOT, IMG_A, IMG_B]);
  });

  it("no images and no screenshot → user content stays a plain string", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    await caller.call(turnOf(userEnv("그냥 텍스트")));
    const [, request] = script.spy.mock.calls[0];
    expect(userMessageOf(request.input).content).toContain("그냥 텍스트");
  });
});

describe("backend_caller — flat client_context envelope", () => {
  /** decode the rendered client_context text block from the user message. */
  function clientContextOf(input: unknown): string {
    const items = input as Array<{ role: string; content: string }>;
    const user = items.find((m) => m.role === "user")!;
    return clientContextTextOf(user.content);
  }

  function userMessageContentOf(input: unknown): unknown {
    const items = input as Array<{ role: string; content: unknown }>;
    return items.find((m) => m.role === "user")!.content;
  }

  function proactiveEnv(): BusEnvelope {
    return {
      seq_id: 7,
      source: "timer_scheduler",
      event_name: "proactive.cowork",
      ts: 1_717_000_000_000,
      payload: { os_idle_ms: 65_000, gap_ms: 3_900_000 },
    };
  }

  it("(a) proactive envelope → trigger line carries kind + idle_elapsed_min; NO input_context/dispatcher_state; user message is proactive marker", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    await caller.call(turnOf(proactiveEnv()));
    const [, request] = script.spy.mock.calls[0];
    const text = clientContextOf(request.input);
    // no leftover keys from the old JSON shape
    expect(text).not.toContain("input_context");
    expect(text).not.toContain("dispatcher_state");
    // trigger line carries kind + idle_elapsed_min = round(3_900_000 / 60000) = 65
    expect(text).toContain("trigger: proactive (the user has been idle for 65min)");
    // no raw event_name/source/seq_id anywhere in the block
    expect(text).not.toContain("event_name");
    expect(text).not.toContain("seq_id");
    // proactive turn (no user_text) → proactive background marker string
    expect(userMessageContentOf(request.input)).toContain("(I've gone quiet for a while)");
  });

  it("(b) user turn → trigger line is 'user message'; time line has timestamp+timezone; no user_text leaks into the client_context block", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    await caller.call(turnOf(userEnv("진짜 텍스트")));
    const [, request] = script.spy.mock.calls[0];
    const text = clientContextOf(request.input);
    expect(text).toContain("trigger: user message");
    expect(text).not.toMatch(/the user has been idle/);
    // first line is "time: <timestamp> (<timezone>)"
    expect(text.split("\n")[0]).toMatch(/^time: \S+ \(\S+\)$/);
    // NO user text in the client_context block
    expect(text).not.toContain("진짜 텍스트");
    // user text appears in the user-role message
    expect(userMessageContentOf(request.input)).toContain("진짜 텍스트");
  });

  it("(c) schedule envelope → trigger line carries kind 'schedule'", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    const env: BusEnvelope = {
      seq_id: 5,
      source: "timer_scheduler",
      event_name: "schedule.morning",
      ts: 1_717_000_000_000,
      payload: {},
    };
    await caller.call(turnOf(env));
    const [, request] = script.spy.mock.calls[0];
    const text = clientContextOf(request.input);
    expect(text).toContain("trigger: schedule");
    expect(text).not.toMatch(/the user has been idle/);
  });

  it("(c2) first_activity milestone envelope → trigger headline + the day-start marker", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    const env: BusEnvelope = {
      seq_id: 6,
      source: "timer_scheduler",
      event_name: "time_milestone.first_activity",
      ts: 1_717_000_000_000,
      payload: { name: "first_activity", local_time: "08:12" },
    };
    await caller.call(turnOf(env));
    const [, request] = script.spy.mock.calls[0];
    expect(clientContextOf(request.input)).toContain(
      "trigger: milestone first_activity (fired at 08:12)",
    );
    expect(userMessageContentOf(request.input)).toContain("(I've just started my day)");
  });

  it("(d) voice envelope → user message content is the STT transcript text, not the proactive marker", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    const env: BusEnvelope = {
      seq_id: 9,
      source: "user_input_source",
      event_name: "user.voice_segment_ready",
      ts: 1_717_000_000_000,
      dnd_override: true,
      payload: { text: "こんにちは" },
    };
    await caller.call(turnOf(env));
    const [, request] = script.spy.mock.calls[0];
    expect(userMessageContentOf(request.input)).toContain("こんにちは");
  });
});

describe("backend_caller — agent settings (reasoning effort)", () => {
  it("getAgentSettings present → reasoning_effort threaded into ChatRequest", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      turnOutput,
      getAgentSettings: () => ({ reasoning_effort: "medium", send_card: true, card: null }),
    });
    await caller.call(turnOf(userEnv()));
    const [, request] = script.spy.mock.calls[0];
    expect(request.reasoning_effort).toBe("medium");
  });

  it("getAgentSettings 'none' → reasoning_effort sent; no instructions without a card", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      turnOutput,
      getAgentSettings: () => ({ reasoning_effort: "none", send_card: true, card: null }),
      getCardText: () => null,
    });
    await caller.call(turnOf(userEnv()));
    const [, request] = script.spy.mock.calls[0];
    expect(request.reasoning_effort).toBe("none");
    expect("instructions" in request).toBe(false);
  });

  it("getAgentSettings 'default' → no reasoning_effort, so the model's own default applies", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      turnOutput,
      getAgentSettings: () => ({ reasoning_effort: "default", send_card: true, card: null }),
      getCardText: () => null,
    });
    await caller.call(turnOf(userEnv()));
    const [, request] = script.spy.mock.calls[0];
    expect("reasoning_effort" in request).toBe(false);
  });

  it("getAgentSettings absent → request carries neither (back-compat)", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    await caller.call(turnOf(userEnv()));
    const [, request] = script.spy.mock.calls[0];
    expect("reasoning_effort" in request).toBe(false);
    expect("instructions" in request).toBe(false);
  });
});

describe("backend_caller — previous-turn line", () => {
  it("reads the slot after the pre-turn interrupt, so a superseded turn is already recorded", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    let previous: PreviousTurn | undefined;
    const output = makeTurnOutput();
    // interrupt() is what reports the superseded turn's cut-off utterance into the slot.
    output.interrupt.mockImplementation(() => {
      previous = { event_name: "user.text_submitted", ended: "interrupted", ts: Date.now() };
    });
    const caller2 = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      turnOutput: output,
      contextProviders: { getPrevious: () => previous },
      logger,
    });

    await caller2.call(turnOf(userEnv()));

    const [, request] = script.spy.mock.calls[0];
    const items = request.input as Array<{ role: string; content: string }>;
    const text = clientContextTextOf(items.find((m) => m.role === "user")!.content);
    expect(text).toContain(
      "previous turn: the reply to user.text_submitted was cut off mid-speech (0min ago)",
    );
  });

  it("renders no previous line when the slot is empty", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    await caller.call(turnOf(userEnv()));
    const [, request] = script.spy.mock.calls[0];
    const items = request.input as Array<{ role: string; content: string }>;
    const text = clientContextTextOf(items.find((m) => m.role === "user")!.content);
    expect(text).toContain("trigger: user message");
    expect(text).not.toContain("previous turn:");
  });
});

describe("backend_caller — overheard lines", () => {
  const block = {
    preset: "p1",
    name: "perlica",
    entries: [{ role: "user" as const, text: "ping", ts: 1_717_000_000_000 }],
    cursor: { ts: 1_717_000_000_000, n: 1 },
  };

  it.each([
    { outcome: "ok", error: null, committed: [[[block]]] },
    { outcome: "network_drop", error: new Error("drop"), committed: [] },
  ])("sends the lines and commits them only on $outcome", async ({ outcome, error, committed }) => {
    const commitOverheard = vi.fn();
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      contextProviders: { getOverheard: () => [block] },
      commitOverheard,
    });
    script.events = error ? [] : [completedEvent({ speech_text: "" })];
    script.error = error;

    expect(await caller.call(turnOf(userEnv("hi")))).toBe(outcome);

    expect(JSON.stringify(script.spy.mock.calls[0][1].input)).toContain(
      "overheard: perlica ↔ user, 1 line",
    );
    expect(commitOverheard.mock.calls).toEqual(committed);
  });
});

describe("backend_caller — do not disturb line on the request transports", () => {
  const LINE =
    "do not disturb: the character is resting at the user's request (for 12min); the rest ends at 08:00 local";

  it.each([
    [
      "responses",
      (request: any) =>
        clientContextTextOf(
          (request.input as Array<{ role: string; content: string }>).find(
            (m) => m.role === "user",
          )!.content,
        ),
    ],
    [
      "chat_completions",
      (request: any) =>
        clientContextTextOf(
          (request.messages as Array<{ role: string; content: string }>).find(
            (m) => m.role === "system" && m.content.startsWith("<client_context>"),
          )!.content,
        ),
    ],
  ] as const)("%s carries the line in its serialized request", async (chatApi, contextOf) => {
    script.events = [completedEvent({ speech_text: "" })];
    const env = userEnv("hi");
    const endsAt = new Date();
    endsAt.setHours(8, 0, 0, 0);
    caller = createBackendCaller({
      config: { ...CONFIG, chat_api: chatApi },
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      turnOutput,
      contextProviders: {
        getRest: () => ({
          kind: "rest",
          choice: "morning",
          startedAt: Date.now() - 720_000,
          endsAt: endsAt.getTime() + 86_400_000,
        }),
      },
    });

    await caller.call(turnOf(env));
    const [, request] = script.spy.mock.calls[0];

    expect(contextOf(JSON.parse(JSON.stringify(request))).split("\n")).toContain(LINE);
  });
});

describe("backend_caller — context wording overrides across transports", () => {
  it.each([
    [
      "responses",
      (request: any) =>
        clientContextTextOf(
          (request.input as Array<{ role: string; content: string }>).find(
            (m) => m.role === "user",
          )!.content,
        ),
    ],
    [
      "chat_completions",
      (request: any) =>
        clientContextTextOf(
          (request.messages as Array<{ role: string; content: string }>).find(
            (m) => m.role === "system" && m.content.startsWith("<client_context>"),
          )!.content,
        ),
    ],
  ] as const)("%s renders identical overridden lines from getContextWording", async (chatApi, contextOf) => {
    script.events = [completedEvent({ speech_text: "" })];
    const getContextWording = vi.fn(() => ({
      dnd_rest: "custom rest{{age}}{{ends}}",
      cue_note: "custom intent: {{context}}",
    }));
    const endsAt = new Date();
    endsAt.setHours(8, 0, 0, 0);
    caller = createBackendCaller({
      config: { ...CONFIG, chat_api: chatApi },
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      turnOutput,
      getContextWording,
      contextProviders: {
        getRest: () => ({
          kind: "rest",
          choice: "morning",
          startedAt: Date.now() - 720_000,
          endsAt: endsAt.getTime() + 86_400_000,
        }),
      },
    });

    await caller.call(
      turnOf({
        seq_id: 2,
        source: "timer_scheduler",
        event_name: "schedule.morning",
        ts: Date.now(),
        payload: { cue_id: "morning", label: "Morning", context: "Stretch" },
      }),
    );
    const [, request] = script.spy.mock.calls[0];
    const lines = contextOf(JSON.parse(JSON.stringify(request))).split("\n");
    expect(lines).toContain(
      "do not disturb: custom rest (for 12min); the rest ends at 08:00 local",
    );
    expect(lines).toContain("cue note custom intent: Stretch");
    expect(getContextWording).toHaveBeenCalledTimes(1);
  });

  it("applies getContextWording in the skill size check before sending", async () => {
    script.events = [completedEvent({ speech_text: "" })];
    caller = createBackendCaller({
      config: CONFIG,
      renderer: { applyDirective } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      stream: script.stream,
      turnOutput,
      getContextWording: () => ({ dnd_rest: "x".repeat(260 * 1024) }),
      contextProviders: {
        getRest: () => ({
          kind: "rest",
          choice: "until_off",
          startedAt: Date.now(),
        }),
      },
    });
    const details: number[] = [];
    const outcome = await caller.call(
      turnOf({
        seq_id: 3,
        source: "user_input_source",
        event_name: "user.text_submitted",
        ts: Date.now(),
        payload: { text: "run", skill: { name: "add-plugin", body: "Add.", args: "" } },
      }),
      undefined,
      (detail) => {
        if ("bytes" in detail && detail.bytes !== undefined) details.push(detail.bytes);
      },
    );
    expect([outcome, script.spy.mock.calls.length, details.length]).toEqual([
      "skill_too_large",
      0,
      1,
    ]);
  });

  it("push renders identical overridden lines from getContextWording", async () => {
    const getContextWording = vi.fn(() => ({
      dnd_focus: "deep work{{age}}{{ends}}",
      cue_note: "intent: {{context}}",
    }));
    const pushTurns = createPushTurns();
    const sentFrames: PushTurnFrame[] = [];
    const pushCaller = createBackendCaller({
      config: { ...CONFIG, chat_api: "push" },
      renderer: { applyDirective: vi.fn() } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      turnOutput,
      getContextWording,
      contextProviders: {
        getRest: () => ({
          kind: "focus",
          choice: "focus_25",
          startedAt: Date.now() - 300_000,
          endsAt: Date.now() + 1_200_000,
        }),
      },
      pushTurn: (frame) => {
        sentFrames.push(frame);
        queueMicrotask(() => {
          pushTurns.rendered(frame.turn_id);
          pushTurns.ended(frame.turn_id);
        });
        return true;
      },
      pushTurns,
      turnFeed: createTurnFeed({ onToolStatus: toolStatusSink, reasoning: createReasoningStore() }),
    });

    const outcome = await pushCaller.call(
      turnOf({
        seq_id: 4,
        source: "timer_scheduler",
        event_name: "schedule.morning",
        ts: Date.now(),
        payload: { cue_id: "morning", label: "Morning", context: "Check PRs" },
      }),
    );

    expect(outcome).toBe("ok");
    expect(getContextWording).toHaveBeenCalledTimes(1);
    expect(sentFrames[0]!.client_context).toContain("do not disturb: deep work (for 5min)");
    expect(sentFrames[0]!.client_context).toContain("cue note intent: Check PRs");
  });
});
