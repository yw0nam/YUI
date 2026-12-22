import { beforeEach, describe, expect, it, vi } from "vitest";

// The dispatcher, the backend caller, the guardrails and the pacer are faked through
// wireDispatcher's collaborators so each test can drive the deps it composes.
const mocks = {
  createDispatcher: vi.fn(),
  createBackendCaller: vi.fn(),
  createGuardrails: vi.fn(),
  createProactivePacer: vi.fn(),
};

import type { EndpointsConfig, Posture, SignalGroup } from "../../contract";
import type { TurnErrorDetail, TurnFailure } from "../../dispatcher/backend/backend-caller";
import type { BusEnvelope } from "../../dispatcher/core/event-bus";
import type { Turn } from "../../dispatcher/turn/turn";
import { createWindowActiveHours } from "../../features/active-hours";
import { createAvatarTools } from "../../io/chat/tools/avatar";
import type { ClientTool } from "../../io/chat/tools/client-tools";
import type { ExpressVocabulary } from "../../io/chat/vocabulary/express-vocabulary";
import { createActiveHoursSettings } from "../../settings/active-hours/active-hours-settings";
import { createBasePaceSettings } from "../../settings/active-hours/base-pace-settings";
import { createDominantHandSettings } from "../../settings/avatar/dominant-hand-settings";
import { createAgentSettings } from "../../settings/backend/agent-settings";
import type { PersistedStorage } from "../../settings/persisted-store";
import { createFlagSettings } from "../../settings/persisted-store";
import { createRestSettings } from "../../settings/rest/rest-settings";
import { createProactiveGapStore } from "../../settings/settings-stores";
import { setLocale } from "../../ui/i18n";
import { wireDispatcher } from "./wire-dispatcher";

function memoryStorage<T>(): PersistedStorage<T> {
  let saved: T | null = null;
  return {
    load: () => saved,
    save: (s) => {
      saved = s;
    },
  };
}

describe("wireDispatcher", () => {
  beforeEach(() => setLocale("en"));

  const setup = (
    windowTools?: ClientTool[],
    endpoints = { chat_base_url: "" } as EndpointsConfig,
    restSettings = createRestSettings(),
    inputOpen = false,
    onTurnDropped: (env: BusEnvelope, reason: string) => void = vi.fn(),
    dominantHandSettings = createDominantHandSettings(),
  ) => {
    const registered: Array<() => void> = [];
    const register = vi.fn((teardown: () => void) => {
      registered.push(teardown);
    });

    let dispatcherDeps:
      | {
          peek?: { enter(): Promise<void>; exit(): Promise<void> };
          isDndOn?: () => boolean;
          isFocusOn?: () => boolean;
          isFocusBreakOf?: (focusStartedAt: number) => boolean;
          onTurnAdmitted?: (turn: Turn) => void;
          onTurnFailed?: (turn: Turn, reason: TurnFailure) => void;
          onUserTurnFailed?: (
            reason: TurnFailure,
            source: "text" | "voice",
            detail?: TurnErrorDetail,
          ) => void;
          drainSignals?: () => SignalGroup[];
          drainUrgentSignals?: () => SignalGroup[];
          restoreSignals?: (env: BusEnvelope) => void;
          onTurnSpoken?: (env: BusEnvelope) => void;
          onTurnDropped?: (env: BusEnvelope, reason: string) => void;
        }
      | undefined;
    const previousTurn = { callFailed: vi.fn() };
    const quotedTurn = { admitted: vi.fn(), failed: vi.fn() };
    const busyUnsubscribe = vi.fn();
    const showVoiceError = vi.fn();
    const showInputError = vi.fn();
    const turnNotice = { show: vi.fn(), clear: vi.fn() };
    const openSettings = vi.fn();
    const setToolPanels = vi.fn<(presentation: unknown) => void>();
    const setToolHidden = vi.fn<(hidden: boolean) => void>();
    let postureChanged: ((posture: Posture) => void) | null = null;
    const postureUnsubscribe = vi.fn();
    const toolPanelsSettings = createFlagSettings(true);
    let vocabulary: ExpressVocabulary = {
      emotionIds: [],
      motionIds: [],
      motionHold: null,
      voice: null,
    };
    const dispatcher = {
      stop: vi.fn(),
      subscribeBusy: vi.fn((_cb: (busy: boolean) => void) => busyUnsubscribe),
      getBodyState: vi.fn(() => ({ posture: { state: "standing" as const }, since: 0 })),
      onPosture: vi.fn((cb: (posture: Posture) => void) => {
        postureChanged = cb;
        return postureUnsubscribe;
      }),
    };
    const guardrails = { setConfig: vi.fn() };
    const pacer = { stop: vi.fn(), noteIntervalChanged: vi.fn() };
    mocks.createDispatcher.mockImplementation((deps: typeof dispatcherDeps) => {
      dispatcherDeps = deps;
      return dispatcher;
    });
    mocks.createBackendCaller.mockReturnValue({ call: vi.fn() });
    mocks.createGuardrails.mockReturnValue(guardrails);
    mocks.createProactivePacer.mockReturnValue(pacer);

    const proactiveGapUnsubscribe = vi.fn();
    const guardrailsOverrideDisposer = vi.fn();
    const activeHoursSettings = createActiveHoursSettings({ storage: memoryStorage() });
    const activeHoursGapSettings = createProactiveGapStore(memoryStorage());
    const activeHours = createWindowActiveHours({
      activeHoursSettings,
      basePaceSettings: createBasePaceSettings({ storage: memoryStorage() }),
      agentSettings: createAgentSettings({ storage: memoryStorage() }),
      proactiveGapSettings: activeHoursGapSettings,
      restSettings,
    });
    // The teardown test asserts the registered gap unsubscribe by identity.
    const subscribeGap = activeHours.subscribeGap.bind(activeHours);
    activeHours.subscribeGap = (cb) => {
      subscribeGap(cb);
      return proactiveGapUnsubscribe;
    };
    const handle = wireDispatcher({
      collaborators: {
        createDispatcher: mocks.createDispatcher,
        createBackendCaller: mocks.createBackendCaller,
        createGuardrails: mocks.createGuardrails,
        createProactivePacer: mocks.createProactivePacer,
      },
      bus: {} as never,
      candidates: { held: vi.fn(), end: vi.fn() },
      presenceSettings: { get: () => ({ value: 60_000 }) } as never,
      renderer: { setToolPanels } as never,
      surfaces: {
        isInputOpen: () => inputOpen,
        showInputError,
        setBusy: vi.fn(),
        setToolHidden,
        showTool: vi.fn(),
        finishTool: vi.fn(),
        hideTool: vi.fn(),
      } as never,
      reasoning: {} as never,
      getEndpoints: () => endpoints,
      getGuardrails: () => ({}) as never,
      getConfig: () => ({}) as never,
      getSecret: () => Promise.resolve(undefined),
      getFetch: () => Promise.resolve(undefined),
      onUsage: () => {},
      chatHistoryStore: {} as never,
      signalHistoryStore: {} as never,
      contextHistory: {} as never,
      overheardStore: {} as never,
      agentSettings: {} as never,
      guardrailsSettings: {
        subscribe: vi.fn(() => guardrailsOverrideDisposer),
      } as never,
      toolPanelsSettings,
      dominantHandSettings,
      activeHours,
      hold: {
        held: () => activeHours.dnd.get().enabled,
        suspended: () => false,
        subscribe: () => () => {},
      },
      oneVoiceSettings: { get: () => ({ enabled: false }) } as never,
      proactiveSettings: { get: () => ({ enabled: false, entries: [] }), setEnabled: vi.fn() },
      scheduleSettings: { get: () => ({ enabled: false, entries: [] }), setEnabled: vi.fn() },
      screenshotSettings: {} as never,
      screenCapturer: {} as never,
      contextProviders: {
        reader: { core: () => ({}) as never, read: async () => ({}) as never },
      },
      voice: { speakFailure: vi.fn() } as never,
      turnLog: {} as never,
      previousTurn: previousTurn as never,
      quotedTurn,
      webSocketTurns: {} as never,
      webSocketClient: null,
      getVocabulary: () => vocabulary,
      windowTools,
      openSettings,
      showVoiceError,
      turnNotice,
      appendTurnRecord: vi.fn(),
      register,
      onTurnDropped,
    });

    return {
      handle,
      dispatcherDeps: dispatcherDeps!,
      registered,
      pacer,
      guardrails,
      dispatcher,
      busyUnsubscribe,
      proactiveGapUnsubscribe,
      guardrailsOverrideDisposer,
      previousTurn,
      quotedTurn,
      showVoiceError,
      showInputError,
      turnNotice,
      openSettings,
      activeHoursSettings,
      activeHoursGapSettings,
      onTurnDropped,
      setToolPanels,
      setToolHidden,
      toolPanelsSettings,
      dominantHandSettings,
      posture: (next: Posture) => postureChanged?.(next),
      postureUnsubscribe,
      setVocabulary: (next: ExpressVocabulary) => {
        vocabulary = next;
      },
    };
  };

  it("reads the live vocabulary when generate_express executes, so a hold drops motion_id", async () => {
    const s = setup();
    const { clientTools } = mocks.createBackendCaller.mock.calls.at(-1)![0];
    const tool = clientTools().get("generate_express")!;

    s.setVocabulary({
      emotionIds: ["neutral"],
      motionIds: ["wave"],
      motionHold: "sitting",
      voice: null,
    });

    await expect(tool.execute({ motion_id: "wave" })).resolves.toBe(
      "partial: motion_id dropped, the body holds its sitting pose",
    );
  });

  it("builds each turn's tools from generate_express and the avatar tools it was given", () => {
    setup(createAvatarTools(() => null));

    const { clientTools } = mocks.createBackendCaller.mock.calls.at(-1)![0];
    expect(
      clientTools()
        .definitions()
        .map((d: { function: { name: string } }) => d.function.name),
    ).toEqual(["generate_express", "body_action"]);
  });

  it.each([
    {},
    {
      chat_base_url: "http://localhost:8642",
      stt_base_url: "",
      tts_base_url: "",
      chat_api: "chat_completions",
      broker_base_url: "http://localhost:3201/mcp",
    } as EndpointsConfig,
  ])("declares generate_express without avatar tools for endpoints %j", (endpoints) => {
    setup(undefined, endpoints as EndpointsConfig);

    const { clientTools } = mocks.createBackendCaller.mock.calls.at(-1)![0];
    expect(
      clientTools()
        .definitions()
        .map((d: { function: { name: string } }) => d.function.name),
    ).toEqual(["generate_express"]);
  });

  // The dispatcher's routing gate holds a self-fired cue while this reads true.
  it("hands the dispatcher the pet window's do-not-disturb, read live", () => {
    const rest = createRestSettings();
    const s = setup(undefined, {} as EndpointsConfig, rest);

    expect(s.dispatcherDeps.isDndOn?.()).toBe(false);
    rest.start("until_off");
    expect(s.dispatcherDeps.isDndOn?.()).toBe(true);
  });

  it("hands the dispatcher whether a Focus runs and whether the break of one still does", () => {
    const rest = createRestSettings();
    const s = setup(undefined, {} as EndpointsConfig, rest);
    const read = (startedAt: number) => [
      s.dispatcherDeps.isFocusOn?.(),
      s.dispatcherDeps.isFocusBreakOf?.(startedAt),
    ];
    const startedAt = Date.now() - 5 * 60_000;

    rest.start("until_off");
    expect(read(startedAt)).toEqual([false, false]);
    rest.start("focus_25", { now: startedAt });
    expect(read(startedAt)).toEqual([true, false]);
    rest.end();
    expect(read(startedAt)).toEqual([false, true]);
    expect(read(startedAt - 1)).toEqual([false, false]);
    rest.end();
    expect(read(startedAt)).toEqual([false, false]);
  });

  it("hands the backend caller the window's StateSnapshot reader", () => {
    setup();
    const { contextProviders } = mocks.createBackendCaller.mock.calls.at(-1)![0];

    expect(contextProviders.reader).toBeDefined();
    expect(contextProviders).not.toHaveProperty("getRest");
  });

  it("holds for an off span while the device switch is off", () => {
    const s = setup();
    s.activeHoursSettings.setSpans([{ start: "00:00", end: "00:00", pace: "off" }]);

    expect(s.dispatcherDeps.isDndOn?.()).toBe(true);
  });

  it("paces the pacer by the pet window's gap and notes each change", () => {
    const s = setup();
    s.activeHoursGapSettings.set(600_000);
    s.activeHoursSettings.setSpans([{ start: "00:00", end: "00:00", pace: "low" }]);
    const { getIntervalMs } = mocks.createProactivePacer.mock.calls.at(-1)![0];

    expect(getIntervalMs()).toBe(1_800_000);

    s.activeHoursSettings.setSpans([{ start: "00:00", end: "00:00", pace: "high" }]);

    expect(getIntervalMs()).toBe(300_000);
    expect(s.pacer.noteIntervalChanged).toHaveBeenCalledTimes(2);
  });

  it("setPeek reaches the dispatcher's peek enter/exit", async () => {
    const s = setup();
    const peek = { enter: vi.fn(async () => {}), exit: vi.fn(async () => {}) };

    // Before the setter the dispatcher's peek calls resolve without a target.
    await s.dispatcherDeps.peek!.enter();
    await s.dispatcherDeps.peek!.exit();
    expect(peek.enter).not.toHaveBeenCalled();
    expect(peek.exit).not.toHaveBeenCalled();

    s.handle.setPeek(peek);
    await s.dispatcherDeps.peek!.enter();
    await s.dispatcherDeps.peek!.exit();
    expect(peek.enter).toHaveBeenCalledTimes(1);
    expect(peek.exit).toHaveBeenCalledTimes(1);
  });

  it("drains, restores and marks only once sources attach", () => {
    const order: string[] = [];
    const onTurnDropped = vi.fn(() => order.push("report"));
    const s = setup(undefined, undefined, createRestSettings(), false, onTurnDropped);

    // Before the sources attach the buffers are empty and nothing is marked.
    expect(s.dispatcherDeps.drainSignals!()).toEqual([]);
    expect(s.dispatcherDeps.drainUrgentSignals!()).toEqual([]);

    const group = (id: string): SignalGroup => ({
      envelope: {
        source: "test",
        event_type: "ping",
        delivery: "batched",
        event_id: id,
        occurred_at: 1,
      },
      items: [{ text: "hi" }],
    });
    const batched = group("e1");
    const urgent = group("e2");
    const signals = {
      drain: vi.fn(() => [batched]),
      drainUrgent: vi.fn(() => [urgent]),
      restore: vi.fn(() => order.push("restore")),
    };
    const schedule = { markSpoken: vi.fn() };
    s.handle.setSources({ signals, schedule });

    expect(s.dispatcherDeps.drainSignals!()).toEqual([batched]);
    expect(s.dispatcherDeps.drainUrgentSignals!()).toEqual([urgent]);

    const env: BusEnvelope = {
      seq_id: 1,
      source: "relation_source",
      event_name: "relation.shift",
      ts: 1,
    };
    s.dispatcherDeps.onTurnDropped!(env, "not_configured");
    expect(order).toEqual(["restore", "report"]);
    expect(onTurnDropped).toHaveBeenCalledExactlyOnceWith(env, "not_configured");

    s.dispatcherDeps.onTurnSpoken!(env);
    expect(schedule.markSpoken).toHaveBeenCalledExactlyOnceWith(env);
  });

  it("hands the admitted turn to the quoted turn and fans a failure out to both ledgers", () => {
    const s = setup();
    const turn: Turn = {
      id: 7,
      trigger: { source: "user_input_source", event_name: "user.text_submitted", ts: 0 },
    };

    expect(s.dispatcherDeps.onTurnAdmitted).toBe(s.quotedTurn.admitted);
    s.dispatcherDeps.onTurnFailed!(turn, "network_drop");

    expect(s.previousTurn.callFailed).toHaveBeenCalledWith(turn, "network_drop");
    expect(s.quotedTurn.failed).toHaveBeenCalledWith(turn);
  });

  it("shows the server's message on the voice error of a failed voice turn", () => {
    const s = setup();

    s.dispatcherDeps.onUserTurnFailed!("network_drop", "voice", {
      message: "rate limit\nreached",
    });

    expect(s.showVoiceError).toHaveBeenCalledWith("network_drop", "rate limit reached");
  });

  it("shows the status with the server's message on the voice error when the failure has one", () => {
    const s = setup();

    s.dispatcherDeps.onUserTurnFailed!("network_drop", "voice", {
      status: 500,
      message: "internal server error",
    });

    expect(s.showVoiceError).toHaveBeenCalledWith("network_drop", "500 internal server error");
  });

  it("keeps the voice error wording of a failure with no server message", () => {
    const s = setup();

    s.dispatcherDeps.onUserTurnFailed!("network_drop", "voice");

    expect(s.showVoiceError).toHaveBeenCalledWith("network_drop", undefined);
  });

  it.each([
    [
      "http_4xx_drop",
      undefined,
      "Auth failed · check API key",
      { label: "Change key", onClick: expect.any(Function) },
    ],
    [
      "network_drop",
      { status: 400, message: "model does not support tools" },
      "400 model does not support tools",
      { label: "Check connection", onClick: expect.any(Function) },
    ],
    ["network_drop", undefined, "No response · check connection", "retry"],
    ["network_drop", { status: 503, message: "overloaded" }, "503 overloaded", "retry"],
    ["network_stall", undefined, "The connection stopped responding", "retry"],
  ] as const)("offers the %s next step on the open input: %j", (reason, detail, message, offer) => {
    const s = setup(undefined, undefined, createRestSettings(), true);

    s.dispatcherDeps.onUserTurnFailed!(reason, "text", detail);

    expect(s.showInputError).toHaveBeenCalledExactlyOnceWith(message, offer);
  });

  it("opens Connection from a key action on the open input", () => {
    const s = setup(undefined, undefined, createRestSettings(), true);
    s.dispatcherDeps.onUserTurnFailed!("http_4xx_drop", "text");

    const offer = s.showInputError.mock.calls[0]![1];
    expect(offer).toEqual({ label: "Change key", onClick: expect.any(Function) });
    offer.onClick();

    expect(s.openSettings).toHaveBeenCalledExactlyOnceWith("conn", "chat_key");
  });

  it.each([
    [
      "voice",
      "http_4xx_drop",
      undefined,
      { message: "Auth failed · check API key", action: { label: "Change key" } },
    ],
    [
      "text",
      "network_drop",
      { status: 400, message: "model does not support tools" },
      { message: "400 model does not support tools", action: { label: "Check connection" } },
    ],
    [
      "voice",
      "not_configured",
      undefined,
      { message: "Not connected yet", action: { label: "Connect" } },
    ],
    ["voice", "network_stall", undefined, { message: "The connection stopped responding" }],
  ] as const)("posts a %s %s failure on the status label when the input is not open: %j", (source, reason, detail, expected) => {
    const s = setup();

    s.dispatcherDeps.onUserTurnFailed!(reason, source, detail);

    expect(s.turnNotice.show).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        message: expected.message,
        ...("action" in expected && {
          action: { label: expected.action.label, onClick: expect.any(Function) },
        }),
      }),
    );
    expect(s.showInputError).not.toHaveBeenCalled();
  });

  it("opens Connection from the notice's key action", () => {
    const s = setup();
    s.dispatcherDeps.onUserTurnFailed!("http_4xx_drop", "voice");

    expect(s.turnNotice.show).toHaveBeenCalledOnce();
    const notice = s.turnNotice.show.mock.calls[0]![0];
    expect(notice.action).toEqual({ label: "Change key", onClick: expect.any(Function) });
    notice.action.onClick();

    expect(s.openSettings).toHaveBeenCalledExactlyOnceWith("conn", "chat_key");
  });

  it("keeps a typed failure on the open input and off the status label", () => {
    const s = setup(undefined, undefined, createRestSettings(), true);

    s.dispatcherDeps.onUserTurnFailed!("http_4xx_drop", "text");

    expect(s.showInputError).toHaveBeenCalledOnce();
    expect(s.turnNotice.show).not.toHaveBeenCalled();
  });

  it("clears the notice when a new turn starts", () => {
    const s = setup();
    const onBusy = s.dispatcher.subscribeBusy.mock.calls[0]![0];

    onBusy(false);
    expect(s.turnNotice.clear).not.toHaveBeenCalled();
    onBusy(true);

    expect(s.turnNotice.clear).toHaveBeenCalledOnce();
  });

  it("draws a turn's tool activity and keeps the held panel while her speech is owed", () => {
    const s = setup();

    s.handle.turnFeed.toolStatus("stream:1", "running", "web_search", { panel: "web" });
    s.handle.toolPanels.speechOwed(true);

    expect(s.setToolPanels.mock.calls.map(([presentation]) => presentation)).toEqual([
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: true,
      },
    ]);
    expect(s.setToolHidden.mock.calls.map(([hidden]) => hidden)).toEqual([true, true]);
  });

  it("hides the panels while she is not standing and brings them back for her return", () => {
    const s = setup();
    s.handle.turnFeed.toolStatus("stream:1", "running", "web_search", { panel: "web" });

    s.posture({ state: "dragging" });
    s.posture({ state: "standing" });

    expect(s.setToolPanels.mock.calls.map(([presentation]) => presentation)).toEqual([
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
      null,
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
    ]);
    expect(s.setToolHidden.mock.calls.map(([hidden]) => hidden)).toEqual([true, false, true]);
  });

  it("hides the panels while the switch is off and brings them back when it is on", () => {
    const s = setup();
    s.handle.turnFeed.toolStatus("stream:1", "running", "web_search", { panel: "web" });

    s.toolPanelsSettings.setEnabled(false);
    s.toolPanelsSettings.setEnabled(true);

    expect(s.setToolPanels.mock.calls.map(([presentation]) => presentation)).toEqual([
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
      null,
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
    ]);
    expect(s.setToolHidden.mock.calls.map(([hidden]) => hidden)).toEqual([true, false, true]);
  });

  it("draws the panels with her dominant hand and follows a change of it", () => {
    const dominantHand = createDominantHandSettings();
    dominantHand.setHand("left");
    const s = setup(undefined, undefined, undefined, undefined, undefined, dominantHand);
    s.handle.turnFeed.toolStatus("stream:1", "running", "web_search", { panel: "web" });

    s.dominantHandSettings.setHand("right");

    expect(s.setToolPanels.mock.calls.map(([presentation]) => presentation)).toEqual([
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "left",
        puzzle: "none",
        lookAtListener: false,
      },
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
    ]);
  });

  it("registers the teardowns in composition order and they run LIFO", () => {
    const s = setup();

    expect(s.registered).toEqual([
      s.pacer.stop,
      s.proactiveGapUnsubscribe,
      s.guardrailsOverrideDisposer,
      // the window's presence
      expect.any(Function),
      // the dispatcher's stop
      expect.any(Function),
      // the tool panels' posture, switch and hand edges
      s.postureUnsubscribe,
      expect.any(Function),
      expect.any(Function),
      // the panel state's long-call timers
      expect.any(Function),
      // the hold's release edge
      expect.any(Function),
      s.busyUnsubscribe,
    ]);

    for (const teardown of [...s.registered].reverse()) teardown();
    expect(s.busyUnsubscribe).toHaveBeenCalledTimes(1);
    expect(s.postureUnsubscribe).toHaveBeenCalledTimes(1);
    expect(s.dispatcher.stop).toHaveBeenCalledTimes(1);
    expect(s.guardrailsOverrideDisposer).toHaveBeenCalledTimes(1);
    expect(s.proactiveGapUnsubscribe).toHaveBeenCalledTimes(1);
    expect(s.pacer.stop).toHaveBeenCalledTimes(1);
  });
});
