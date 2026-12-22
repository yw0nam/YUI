// @vitest-environment jsdom
/** A Focus through the real turn core, state reader and pet sources: what a user turn tells the backend, and whether its reply is spoken. */
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));
vi.mock("../../io/voice/tts/audio-player", () => ({
  // A clip that starts and is still playing when the test ends.
  createWebAudioSink: () => ({
    play: (_wav: ArrayBuffer, _onAmplitude: unknown, onStart?: (durationMs: number) => void) => {
      onStart?.(1_000);
      return new Promise<void>(() => {});
    },
    stop: () => {},
  }),
}));
vi.mock("../../io/voice/stt-vad", () => ({
  createSttVad: () => ({ start: async () => {}, stop: () => {}, dispose: async () => {} }),
}));

import { guardrailsFixture } from "../../config/load-test-helpers";
import type { ClientContext, EndpointsConfig } from "../../contract";
import type { createBackendCaller } from "../../dispatcher/backend/backend-caller";
import { createEventBus } from "../../dispatcher/core/event-bus";
import { createUserInputSource } from "../../dispatcher/sources/user-input-source";
import { createWindowActiveHours, wireFocusEnded } from "../../features/active-hours";
import { createReasoningStore } from "../../io/bridge/reasoning/reasoning-store";
import { createSettingsStores } from "../../settings/settings-stores";
import { createVoiceInputStatus } from "../../ui/chips/voice-input-status";
import { createSurfaces } from "../../ui/surfaces/surfaces";
import { noTool } from "../../ui/surfaces/test-helpers";
import { createConversationStores } from "../settings/conversation-stores";
import { type TurnCorePhase1, wireTurnCore } from "./turn-core";
import { wireDispatcher } from "./wire-dispatcher";
import { wirePetSources } from "./wire-pet-sources";
import { wireStateReader } from "./wire-state-reader";

const teardowns: Array<() => void> = [];

afterEach(() => {
  for (const teardown of teardowns.splice(0).reverse()) teardown();
  document.body.replaceChildren();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Outcome = "ok" | "network_drop";

/** `silent` settles every call without a line; absent, each call speaks one and is ok. */
async function petWindow(silent?: () => Outcome | Promise<Outcome>) {
  const register = (teardown: () => void): void => void teardowns.push(teardown);
  const settings = createSettingsStores();
  settings.fillerSettings.setEnabled(false);
  settings.oneVoiceSettings.setEnabled(false);
  settings.bubbleDisplaySettings.setMode("voice_only");
  const conversation = createConversationStores();
  const activeHours = createWindowActiveHours(settings);
  register(activeHours.dispose);
  const hold = {
    held: () => activeHours.dnd.get().enabled,
    suspended: () => false,
    subscribe: (cb: () => void) => activeHours.dnd.subscribe(cb),
  };
  const mount = document.body.appendChild(document.createElement("div"));
  let voiceAvailable = (): boolean => false;
  const surfaces = Object.assign(
    createSurfaces({
      mount,
      tool: noTool,
      compact: true,
      bubbleDisplay: () => settings.bubbleDisplaySettings.get().mode,
      voiceAvailable: () => voiceAvailable(),
    }),
    { setToolHidden: () => {}, setToolPanels: () => {} },
  );
  register(surfaces.dispose);
  const lease = () => ({ release: () => {}, releaseAfterHold: () => {} });
  const renderer = {
    setMouthOpen: () => {},
    stopMouth: () => {},
    showFace: lease,
    showFaceBeneath: lease,
    playMotion: () => null,
    getCurrentMotion: () => null,
    endStateMotion: () => {},
    setAttentionPhase: () => {},
    showReactionMark: () => {},
    applyDirective: () => {},
    canResolveEmotion: () => true,
  };
  const endpoints = {
    chat_base_url: "http://chat.test/v1",
    stt_base_url: "",
    tts_base_url: "http://tts.test",
    tts_model: "irodori-tts",
  } as EndpointsConfig;
  const appConfig = {
    avatar: { peek: {} },
    filler: {
      gap_ms: 1,
      gap_jitter_ms: 0,
      max_repeats: 0,
      gap_growth: 1,
      long_wait_ms: 1,
      pools: {},
    },
    screen: { prev_dwell_ms: 600_000, settle_ms: 90_000, long_session_ms: 2_700_000 },
  };
  const config = { get: () => appConfig, secrets: { get: async () => undefined } };
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  const synthesised: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/v1/audio/speech"))
        synthesised.push(JSON.parse(init?.body as string).input);
      return new Response(new ArrayBuffer(4));
    }),
  );

  const bus = createEventBus();
  register(wireFocusEnded({ bound: false, activeHours, bus }));
  const stateReader = wireStateReader({
    frontmost: () => undefined,
    rest: () => activeHours.rest(),
    mood: () => null,
    relations: () => [],
    together: () => null,
    lastTogether: () => null,
    presets: () => [],
    openIds: () => [],
    selfId: () => "default",
    bubbleMode: () => settings.bubbleDisplaySettings.get().mode,
    holding: () => null,
    mouth: () => null,
    away: () => null,
    vrm: () => null,
    threads: null,
    footprint: async () => null,
    floorTolerancePx: () => 0,
  });
  const told: { doNotDisturb: ClientContext["do_not_disturb"]; payload: unknown }[] = [];
  // The backend at the call's edge: it reads the state a turn is sent with and speaks one line.
  const fakeCaller = ((deps: Parameters<typeof createBackendCaller>[0]) => ({
    async call(turn: { id: number; trigger: { event_name: string; payload?: unknown } }) {
      told.push({
        doNotDisturb: deps.contextProviders?.reader?.core().do_not_disturb,
        payload: turn.trigger.payload,
      });
      if (silent) return silent();
      deps.turnOutput?.speak(`Reply ${told.length}.`, {
        turn_id: String(turn.id),
        event_name: turn.trigger.event_name,
      });
      return "ok";
    },
  })) as unknown as typeof createBackendCaller;
  const core = await wireTurnCore(
    appConfig as never,
    {
      config,
      renderer,
      surfaces,
      settings,
      activeHours,
      conversation,
      bus,
      candidates: { held: () => {}, end: () => {} },
      userInput: createUserInputSource(bus),
      voiceInputStatus: createVoiceInputStatus(),
      vrm: {
        vrmSelection: { getActive: () => ({ url: "/a.vrm" }) },
        loadVrmSerialized: async () => {},
        onVrmLoaded: () => () => {},
      },
      speaker: {
        speakerSelection: { getActive: () => ({ id: "rin", ref_url: "/rin.wav" }) },
        voiceSchemaStore: { get: () => undefined },
        migrateVoiceIds: async () => {},
        refreshVoiceList: async () => ({ kind: "skipped" }),
        checkTtsServer: async () => null,
      },
      reasoning: createReasoningStore(),
      getEndpoints: () => endpoints,
      getGuardrails: guardrailsFixture,
      unifiedShown: { get: () => false },
    } as unknown as TurnCorePhase1,
    {
      contextProviders: { reader: stateReader.reader },
      screenCapturer: {} as never,
      turnNotice: { show: () => {}, clear: () => {} },
      asks: { put: () => {}, remove: () => {} },
      hold,
      readSkill: async () => "",
      collaborators: {
        applyAvatarConfig: () => {},
        wireDispatcher: (deps) =>
          wireDispatcher({ ...deps, collaborators: { createBackendCaller: fakeCaller } }),
      },
      register,
      ensureActive: () => {},
    },
  );
  voiceAvailable = core.voice.voiceAvailable;
  core.start();
  const { signalsSource } = wirePetSources({
    mount,
    signalHistory: conversation.signalHistoryStore,
    bus,
    config: config as never,
    settings,
    dispatcher: core.dispatcher,
    pacer: core.pacer,
    hold,
    paceFactor: activeHours.paceFactor,
    onCharacterAddressed: () => () => {},
    onUserTurnRouted: () => () => {},
    core,
    petTools: { setWaiting: () => {} },
    stateReader,
    threads: null,
    candidates: { held: () => {}, end: () => {} },
    register,
  });
  return { core, mount, rest: settings.restSettings, signalsSource, synthesised, told };
}

it("a user turn in a Focus tells how many items wait and gets a written reply; the one after it carries the item and is spoken", async () => {
  vi.useFakeTimers();
  const startedAt = new Date(2026, 5, 15, 10, 0).getTime();
  vi.setSystemTime(startedAt);
  const w = await petWindow();
  // The signals source subscribes to its inbox on a later microtask.
  await vi.advanceTimersByTimeAsync(0);
  const shown = () => {
    const bubble = w.mount.querySelector<HTMLElement>(".yui-bubble")!;
    return bubble.classList.contains("is-visible") ? bubble.textContent : null;
  };
  w.rest.start("focus_25", { goal: "the report" });
  w.signalsSource.offer({
    envelope: {
      source: "n8n",
      event_type: "workflow_done",
      delivery: "batched",
      event_id: "run-1",
      occurred_at: Date.now(),
    },
    items: [{ ok: true }],
    plugin: "n8n",
  });

  w.core.submitUser("hi", []);
  await vi.advanceTimersByTimeAsync(2_000);

  expect(w.told).toEqual([
    {
      doNotDisturb: {
        kind: "focus",
        since: startedAt,
        ends_local: "10:25",
        goal: "the report",
        waiting: 1,
      },
      payload: { text: "hi" },
    },
  ]);
  expect(shown()).toContain("Reply 1.");
  expect(w.synthesised).toEqual([]);

  w.rest.end();
  w.core.submitUser("done", []);
  await vi.advanceTimersByTimeAsync(2_000);

  expect(w.told[1]).toMatchObject({
    doNotDisturb: undefined,
    payload: { text: "done", signals: [{ items: [{ ok: true }] }] },
  });
  expect(shown()).toBeNull();
  expect(w.synthesised).toEqual(["Reply 2."]);
});

it("a closing turn that lost the connection is sent again during its break, and not after End now", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 15, 10, 0));
  const w = await petWindow(() => "network_drop");
  w.rest.start("focus_25");
  await vi.advanceTimersByTimeAsync(60_000);
  w.rest.end();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(w.told).toHaveLength(1);

  await vi.advanceTimersByTimeAsync(30_000);
  expect(w.told).toHaveLength(2);

  w.rest.end();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(w.told).toHaveLength(2);
  expect(w.core.dispatcher.queue()).toEqual([]);
});

it("a break's end question waiting behind a running reply is not sent once the user starts a Rest", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 15, 10, 0));
  let reply: Outcome | Promise<Outcome> = "ok";
  const w = await petWindow(() => reply);
  w.rest.start("focus_25");
  await vi.advanceTimersByTimeAsync(60_000);
  w.rest.end();
  await vi.advanceTimersByTimeAsync(5 * 60_000 - 1_000);

  let settle!: (outcome: Outcome) => void;
  reply = new Promise((resolve) => {
    settle = resolve;
  });
  w.core.submitUser("hi", []);
  await vi.advanceTimersByTimeAsync(2_000);
  expect(w.core.dispatcher.queue().map((env) => env.event_name)).toEqual(["focus.break_ended"]);

  w.rest.start("hour");
  settle("ok");
  await vi.advanceTimersByTimeAsync(1_000);

  expect(w.told.map((turn) => turn.payload)).toEqual([
    expect.objectContaining({ break_min: 5 }),
    { text: "hi" },
  ]);
  expect(w.core.dispatcher.queue()).toEqual([]);
});
