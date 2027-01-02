/** The real turn core, state reader and pet sources over a real bubble, with the backend, the synthesis fetch and the audio sink faked at the edge. */
import { vi } from "vitest";
import { guardrailsFixture } from "../../config/load-test-helpers";
import type { ClientContext, EndpointsConfig, InputContext } from "../../contract";
import type { createBackendCaller } from "../../dispatcher/backend/backend-caller";
import { createEventBus } from "../../dispatcher/core/event-bus";
import { createUserInputSource } from "../../dispatcher/sources/user-input-source";
import { createWindowActiveHours, wireFocusEnded } from "../../features/active-hours";
import { createEffectiveHold, createSuspension } from "../../features/step-aside";
import { createDelegationsStore } from "../../io/bridge/delegations/delegations-store";
import { createReasoningStore } from "../../io/bridge/reasoning/reasoning-store";
import type { WebSocketClient } from "../../io/chat/websocket/websocket-client";
import type { ScreenCapturer } from "../../io/window/capture/screen-source-provider";
import { createSettingsStores } from "../../settings/settings-stores";
import { createVoiceInputStatus } from "../../ui/chips/voice-input-status";
import { createSurfaces } from "../../ui/surfaces/surfaces";
import { noTool } from "../../ui/surfaces/test-helpers";
import { createConversationStores } from "../settings/conversation-stores";
import { type TurnCorePhase1, wireTurnCore } from "./turn-core";
import type { wireVocabulary } from "./vocabulary/wire-vocabulary";
import { wireDispatcher } from "./wire-dispatcher";
import { wirePetSources } from "./wire-pet-sources";
import { wireStateReader } from "./wire-state-reader";

const teardowns: Array<() => void> = [];

export function closePetWindows(): void {
  for (const teardown of teardowns.splice(0).reverse()) teardown();
  document.body.replaceChildren();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
}

export type Outcome = "ok" | "network_drop";

/** A socket whose frames a test pushes; whatever is sent on it is dropped. */
function fakeSocket() {
  const listeners = new Map<PropertyKey, Set<(frame: unknown) => void>>();
  const socket = new Proxy(
    { getCommands: () => [] },
    {
      get(target, name) {
        if (name in target) return target[name as keyof typeof target];
        if (!String(name).startsWith("on")) return () => undefined;
        return (cb: (frame: unknown) => void) => {
          const own = listeners.get(name) ?? new Set();
          listeners.set(name, own.add(cb));
          return () => own.delete(cb);
        };
      },
    },
  ) as unknown as WebSocketClient;
  const push = (name: keyof WebSocketClient, frame?: object): void => {
    for (const cb of listeners.get(name) ?? []) cb(frame);
  };
  return { socket, push };
}

/** `silent` settles every call without a line; absent, each call speaks one and is ok. */
export async function petWindow(
  silent?: () => Outcome | Promise<Outcome>,
  overrides: { screenCapturer?: Pick<ScreenCapturer, "capture"> } = {},
) {
  const register = (teardown: () => void): void => void teardowns.push(teardown);
  const settings = createSettingsStores();
  settings.fillerSettings.setEnabled(false);
  settings.oneVoiceSettings.setEnabled(false);
  settings.bubbleDisplaySettings.setMode("voice_only");
  const conversation = createConversationStores();
  const activeHours = createWindowActiveHours(settings);
  register(activeHours.dispose);
  const away = { manual: false, presentation: false };
  const lock = { on: false };
  const onAway = new Set<() => void>();
  const follow = <T>(read: () => T) => ({
    get: read,
    subscribe(cb: (value: T) => void) {
      const report = (): void => cb(read());
      onAway.add(report);
      return () => onAway.delete(report);
    },
  });
  const hold = createEffectiveHold({
    rest: {
      get: () => activeHours.dnd.get().enabled,
      subscribe: (cb) => activeHours.dnd.subscribe((dnd) => cb(dnd.enabled)),
    },
    away: follow(() => away),
    lock: follow(() => lock.on),
  });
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
    { setToolPanels: () => {} },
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
    noticing: () => settings.noticingSettings.get(),
    decisionHealth: () => settings.decisionHealthSettings.get(),
  });
  const told: {
    doNotDisturb: ClientContext["do_not_disturb"];
    payload: unknown;
    screenshot?: InputContext["screenshot"];
  }[] = [];
  const turnIds: string[] = [];
  // The backend at the call's edge: it reads the state a turn is sent with and speaks one line.
  const fakeCaller = ((deps: Parameters<typeof createBackendCaller>[0]) => ({
    async call(turn: { id: number; trigger: { event_name: string; payload?: unknown } }) {
      turnIds.push(String(turn.id));
      const screenshot = await deps.contextProviders?.getScreenshot?.(turn.trigger as never);
      told.push({
        doNotDisturb: deps.contextProviders?.reader?.core().do_not_disturb,
        payload: turn.trigger.payload,
        ...(screenshot === undefined ? {} : { screenshot }),
      });
      if (silent) return silent();
      deps.turnOutput?.speak(`Reply ${told.length}.`, {
        turn_id: String(turn.id),
        event_name: turn.trigger.event_name,
      });
      return "ok";
    },
  })) as unknown as typeof createBackendCaller;
  const { socket, push } = fakeSocket();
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
      webSocketClient: socket,
      delegations: createDelegationsStore(),
      delegationHistory: { merge: () => {} },
      onStopTurns: () => () => {},
    } as unknown as TurnCorePhase1,
    {
      contextProviders: { reader: stateReader.reader },
      screenCapturer: (overrides.screenCapturer ?? {}) as never,
      turnNotice: { show: () => {}, clear: () => {} },
      asks: { put: () => {}, remove: () => {} },
      hold,
      readSkill: async () => "",
      collaborators: {
        applyAvatarConfig: () => {},
        wireVocabulary: (() => ({
          subscribe: () => () => {},
          dispose: () => {},
        })) as unknown as typeof wireVocabulary,
        wireDispatcher: (deps) =>
          wireDispatcher({ ...deps, collaborators: { createBackendCaller: fakeCaller } }),
      },
      register,
      ensureActive: () => {},
    },
  );
  voiceAvailable = core.voice.voiceAvailable;
  stateReader.bindVoice(() => core.voice.voiceStatus());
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
    screenCapturer: (overrides.screenCapturer ?? {}) as never,
    onCharacterAddressed: () => () => {},
    onUserTurnRouted: () => () => {},
    core,
    petTools: { setWaiting: () => {} },
    stateReader,
    threads: null,
    chatHistory: conversation.chatHistoryStore,
    characterName: () => "Yui",
    candidates: { held: () => {}, end: () => {} },
    activeHours,
    agentConnected: () => true,
    register,
  });
  const { stopTurn, cutTurn } = await core.connect({
    onSubmit: () => {},
    motionCatalog: {} as never,
  });
  register(
    createSuspension({
      hold,
      frameLoop: { suspend: () => {}, resume: () => {} },
      locomotion: { hold: () => {} },
      cutTurn,
      stage: { leave: () => {}, arrive: () => {} },
    }).dispose,
  );
  /** She steps aside or a presentation starts, or the screen locks; every one ends with `false`. */
  const setAway = (kind: keyof typeof away | "locked", on: boolean): void => {
    if (kind === "locked") lock.on = on;
    else away[kind] = on;
    for (const report of [...onAway]) report();
  };
  return {
    core,
    mount,
    push,
    bus,
    rest: settings.restSettings,
    setAway,
    settings,
    signalsSource,
    stopTurn,
    surfaces,
    synthesised,
    told,
    turnIds,
  };
}
