/** The chat turn every backend-facing window runs: voice, dispatcher, STT, VRM load, vocabulary, WebSocket transport, stop, and submit. */
import type { AppConfig } from "../../config/load";
import type { ConfigStore } from "../../config/store";
import {
  type EndpointsConfig,
  isTimeSensitive,
  isWebSocketApi,
  SIGNALS_TIME_SENSITIVE_EVENT_NAME,
  type SignalGroup,
  type SkillCall,
  type Usage,
  type UtteranceIdentity,
} from "../../contract";
import type { CandidateRecorder } from "../../dispatcher/backend/candidate-recorder";
import { signalsOf } from "../../dispatcher/backend/context-builder";
import type { EventBus } from "../../dispatcher/core/event-bus";
import type { Guardrails, GuardrailsConfig } from "../../dispatcher/core/guardrails";
import type { ProactivePacer } from "../../dispatcher/core/proactive-pacer";
import type { Dispatcher } from "../../dispatcher/dispatcher";
import { createSkillTurns, type SkillTurnSubmit } from "../../dispatcher/sources/skill-turns";
import type { UserInputSource } from "../../dispatcher/sources/user-input-source";
import type { Turn } from "../../dispatcher/turn/turn";
import type { WindowActiveHours } from "../../features/active-hours";
import type { AskQueue } from "../../features/ask";
import type { EffectiveHold } from "../../features/step-aside";
import { wireThreadsAttach } from "../../features/threads";
import type { DelegationHistory } from "../../io/bridge/delegations/delegation-history";
import type { DelegationsStore } from "../../io/bridge/delegations/delegations-store";
import type { ReasoningStore } from "../../io/bridge/reasoning/reasoning-store";
import type { SettingsBridge, VoiceSegment } from "../../io/bridge/settings-bridge";
import { appendRecord } from "../../io/chat/record/turn-record-log";
import { type ClientTool, createClientToolRegistry } from "../../io/chat/tools/client-tools";
import type { WebSocketClient } from "../../io/chat/websocket/websocket-client";
import { selectFetch } from "../../io/http/select-fetch";
import type { ServerVoiceSchemaReader } from "../../io/voice/tts/tts-synth";
import { readServerVoiceSchema } from "../../io/voice/voices/voice-schema-store";
import { createLogger } from "../../logger";
import type { Renderer } from "../../renderer";
import { presetIdForWindow } from "../../settings/preset/active-preset";
import type { SettingsStores } from "../../settings/settings-stores";
import type { UnifiedShown } from "../../settings/unified/unified-shown";
import type { VoiceInputStatus } from "../../ui/chips/voice-input-status";
import type { RoutedSurfaces } from "../../ui/surfaces/surfaces-router";
import type { ConversationStores } from "../settings/conversation-stores";
import {
  applyAvatarConfig,
  type wireSpeakerSelection,
  type wireVrmSelection,
} from "../settings/wire-avatar";
import type { MotionCatalogWiring } from "../settings/wire-motion-catalog";
import { type VocabularyWiring, wireVocabulary } from "./vocabulary/wire-vocabulary";
import { createUnifiedVoice } from "./voice/unified-voice";
import {
  type TurnVoice,
  type VoiceHost,
  type VoicePersistence,
  wireTurnVoice,
} from "./voice/wire-voice";
import { wireAskSession } from "./websocket/ask-session";
import { wirePlayback } from "./websocket/playback";
import { wireBackendCommands } from "./websocket/wire-backend-commands";
import { wireStopButton, wireWebSocketTransport } from "./websocket/wire-websocket";
import { type DispatcherSources, wireDispatcher } from "./wire-dispatcher";

const log = createLogger("bootstrap");

type DispatcherDeps = Parameters<typeof wireDispatcher>[0];

/** The handles a window that hosts the chat turn built before its config loaded. */
export interface TurnCorePhase1 {
  bound?: boolean;
  config: ConfigStore;
  renderer: Renderer;
  surfaces: RoutedSurfaces;
  settings: SettingsStores;
  /** This pet window's active hours: the proactive gap, its pace factor and the do-not-disturb hold. */
  activeHours: Pick<
    WindowActiveHours,
    | "gapMs"
    | "subscribeGap"
    | "paceFactor"
    | "dnd"
    | "rest"
    | "isFocusOn"
    | "subscribeRest"
    | "focusBreak"
  >;
  conversation: ConversationStores;
  bus: EventBus;
  /** This window's candidate recorder: one line per self-started candidate when it ended. */
  candidates: CandidateRecorder;
  userInput: UserInputSource;
  voiceInputStatus: VoiceInputStatus;
  vrm: ReturnType<typeof wireVrmSelection>;
  speaker: ReturnType<typeof wireSpeakerSelection>;
  /** The WebSocket client, when the chat protocol is websocket. The host owns its lifetime. */
  webSocketClient?: WebSocketClient;
  /** The backend's delegations list, fed by the WebSocket client's `delegations` frames. */
  delegations: DelegationsStore;
  /** The persisted history every `delegations` frame folds into. */
  delegationHistory: DelegationHistory;
  /** The backend's reasoning text, fed by the WebSocket client's reasoning frames and the streaming path. */
  reasoning: ReasoningStore;
  getEndpoints(): EndpointsConfig;
  /** Effective guardrails — the editable caps layered on configs/guardrails.json. */
  getGuardrails(): GuardrailsConfig;
  /** Effective push-to-talk shortcut: the stored value over the bundled hotkeys.push_to_talk. */
  getPushToTalk(): string;
  /** Subscribes to the unified chat window's stop button or its answer to speech onset; every pet
   * window stops its running turn and speech. */
  onStopTurns(cb: () => void): () => void;
  /** Subscribes to the settings window's motion Play previews for this preset. */
  onMotionPreview: SettingsBridge["onMotionPreview"];
  /** Whether the unified chat window is shown; while it is, speech goes to it. */
  unifiedShown: Pick<UnifiedShown, "get">;
  /** Sends a recognized segment to the unified chat window. */
  emitVoiceSegment(event: VoiceSegment): void;
  /** Tells the unified chat window the user started speaking, with barge-in on. */
  emitSpeechOnset(): void;
  /** The bridge Threads are attached over; main's window only, since only main can read Threads. */
  threadsAttach?: Pick<
    SettingsBridge,
    "onThreadsAttachRequest" | "emitThreadsAttached" | "onThreadsReady" | "onUserTurnRouted"
  >;
}

export interface TurnCore {
  voice: TurnVoice;
  /** A turn's identity and whether the backend started it by itself over the WebSocket transport. */
  turns: {
    identity(turnId: string): UtteranceIdentity;
    isUnsolicited(turnId: string): boolean;
    /** The signal groups the current turn ran with, when `line` is its own line. */
    signals(line: UtteranceIdentity): readonly SignalGroup[];
  };
  /** A user turn's submit that reads a Skill command's body first; the routed source submits through it too. */
  submitUser: SkillTurnSubmit;
  dispatcher: Dispatcher;
  guardrails: Guardrails;
  pacer: ProactivePacer;
  /** The preset's transcript store, read by the noticing state. */
  chatHistoryStore: ConversationStores["chatHistoryStore"];
  /** The assembled card the backend caller reads, when this window sends one. */
  getCardText?: DispatcherDeps["getCardText"];
  setPeek(peek: { enter(): Promise<void>; exit(): Promise<void> }): void;
  setSources(sources: DispatcherSources): void;
  setProactiveSource(source: { noteInteraction(ts?: number): void }): void;
  setStrolling(walker: { isStrolling(): boolean }): void;
  /** Binds whether the Focus armchair has her dozing, which picks the filler opening. */
  bindDozing(get: () => boolean): void;
  /** Calls `listener` with each turn the dispatcher admits. */
  onTurnAdmitted(listener: (turn: Turn) => void): () => void;
  /** Binds the window's availability owner, which the tool panels' puzzled reaction asks. */
  setAvailability(availability: { isInTurnReactionFree(): boolean }): void;
  /** Whether the tool panels are showing, which keeps the Focus armchair from dozing or standing her up. */
  isToolsActive(): boolean;
  /** Starts the dispatcher on the bus. */
  start(): void;
  /** Submits a recognized voice segment through the same route as open-mic STT. */
  submitVoice: (text: string) => void;
  /** Interrupts speech and cuts the reply, regardless of the VAD barge-in setting. */
  bargeIn: () => void;
  /** Loads the vocabulary, routes the WebSocket client, and wires the stop button and the submit path. */
  connect(hooks: {
    onSubmit: () => void;
    motionCatalog: MotionCatalogWiring;
  }): Promise<{ vocabulary: VocabularyWiring; stopTurn: () => string[]; cutTurn: () => string[] }>;
}

/** The modules wireTurnCore composes; a test substitutes them to isolate the turn core. */
export interface TurnCoreCollaborators {
  wireVoice?: typeof wireTurnVoice;
  wireDispatcher?: typeof wireDispatcher;
  wireVocabulary?: typeof wireVocabulary;
  applyAvatarConfig?: typeof applyAvatarConfig;
  wirePlayback?: typeof wirePlayback;
  wireWebSocketTransport?: typeof wireWebSocketTransport;
}

/**
 * The chat turn every window that talks to the backend runs: voice, dispatcher, STT, the avatar,
 * the WebSocket transport, stop and submit. Built through the VRM load; the host runs
 * start() and connect() at the points its own wiring leaves for them.
 */
export async function wireTurnCore(
  cfg: AppConfig,
  phase1: TurnCorePhase1,
  deps: {
    contextProviders: DispatcherDeps["contextProviders"];
    onTurnDropped?: DispatcherDeps["onTurnDropped"];
    screenCapturer: DispatcherDeps["screenCapturer"];
    openSettings?: DispatcherDeps["openSettings"];
    turnNotice: DispatcherDeps["turnNotice"];
    getCardText?: DispatcherDeps["getCardText"];
    /** Where voice-on intent is kept across runs; a window that passes none starts every run silent. */
    voicePersistence?: VoicePersistence;
    /** A window that owns capture intent itself. */
    voiceHost?: VoiceHost;
    /** The tools beside generate_express, declared on every transport; none outside Tauri. */
    windowTools?: readonly ClientTool[];
    /** A turn is over — the over edge, or the next begin displacing it. */
    onTurnClosed?: DispatcherDeps["onTurnClosed"];
    /** The preset a turn's reply was addressed to, recorded on its transcript entry. */
    addressedTo?: (turnId: string) => string | undefined;
    /** This pet window's ask queue; the WebSocket client's Asks join it. */
    asks: Pick<AskQueue, "put" | "remove">;
    /** This pet window's effective hold: Rest, Step aside, presentation and the lock. */
    hold: Pick<EffectiveHold, "held" | "suspended" | "subscribe">;
    /** Reads a Skill command's body from the MCP host. */
    readSkill: (call: Omit<SkillCall, "args">) => Promise<string>;
    /** Holds self-fired/proactive turns in waiting while true (launch Entrance). */
    isDeferringProactive?: () => boolean;
    collaborators?: TurnCoreCollaborators;
    register: (dispose: () => void) => void;
    ensureActive: () => void;
  },
): Promise<TurnCore> {
  const {
    wireVoice = wireTurnVoice,
    wireDispatcher: createDispatcher = wireDispatcher,
    wireVocabulary: createVocabulary = wireVocabulary,
    applyAvatarConfig: applyAvatar = applyAvatarConfig,
    wirePlayback: connectPlayback = wirePlayback,
    wireWebSocketTransport: connectWebSocketTransport = wireWebSocketTransport,
  } = deps.collaborators ?? {};
  const {
    config,
    renderer,
    surfaces,
    settings,
    conversation,
    bus,
    userInput,
    voiceInputStatus,
    vrm,
    speaker,
    webSocketClient,
    delegations,
    delegationHistory,
    reasoning,
    getEndpoints,
    getGuardrails,
  } = phase1;
  const { register, ensureActive } = deps;
  // The message routes and the routed source share it, so their turns leave in the order sent.
  const skillTurns = createSkillTurns({
    submit: (...args) => userInput.submit(...args),
    read: deps.readSkill,
  });
  const {
    contextHistory,
    sessionDiagnostics,
    chatHistoryStore,
    signalHistoryStore,
    overheardStore,
  } = conversation;
  const { vrmSelection, loadVrmSerialized } = vrm;
  const { speakerSelection, refreshVoiceList, migrateVoiceIds } = speaker;
  const getServerVoiceSchema: ServerVoiceSchemaReader = (eps, adapter) =>
    readServerVoiceSchema(speaker.voiceSchemaStore, eps, adapter);
  // Published by connect(); a turn reads it when it builds its client tools.
  let vocabulary: VocabularyWiring | undefined;
  // Whether speech is still owed reaches the tool panels; the panel state is built with the feed below.
  let onAudioOwed: (owed: boolean) => void = () => {};

  const attached = phase1.threadsAttach
    ? wireThreadsAttach({
        bridge: phase1.threadsAttach,
        surfaces,
        selfPresetId: presetIdForWindow(),
        register,
      })
    : undefined;
  const unifiedVoice = createUnifiedVoice({
    shown: phase1.unifiedShown,
    bargeIn: () => settings.vadSettings.get().bargeIn,
    sendSegment: (text) => phase1.emitVoiceSegment({ text }),
    submitHere(text) {
      // A spoken message carries the chips the input shows, as a typed one does.
      const threads = attached?.get() ?? [];
      userInput.submitVoice(text, threads);
      if (text.trim()) attached?.drop(threads);
    },
    emitSpeechOnset: phase1.emitSpeechOnset,
  });
  const turnVoice = wireVoice({
    renderer,
    surfaces,
    voiceInputStatus,
    voicePersistence: deps.voicePersistence,
    bound: phase1.bound,
    voiceHost: deps.voiceHost,
    // The panel state arrives with the feed below, so accept the report now and reach it then.
    onAudioOwed: (owed) => onAudioOwed(owed),
    ttsSettings: settings.ttsSettings,
    oneVoiceSettings: settings.oneVoiceSettings,
    lipsyncSettings: settings.lipsyncSettings,
    fillerSettings: settings.fillerSettings,
    readingsSettings: settings.readingsSettings,
    ttsParamsSettings: settings.ttsParamsSettings,
    vadSettings: settings.vadSettings,
    speakerSelection,
    getServerVoiceSchema,
    refreshVoiceList,
    checkTtsServer: speaker.checkTtsServer,
    getEndpoints,
    getConfig: () => config.get(),
    isWritten: (identity) =>
      phase1.activeHours.rest()?.voiceOff === true && !isTimeSensitive(identity),
    isHeld: () => deps.hold.held(),
    isSuspended: () => deps.hold.suspended(),
    getSecret: (name) => config.secrets.get(name),
    submitVoice: unifiedVoice.segment,
    onVoiceTurnStart: () => unifiedVoice.speechActive(),
    restoreThreads: attached?.restore,
    register,
  });
  const { voice, voiceInput, voiceErrorDwell, turnLog, previousTurn, quotedTurn, webSocketTurns } =
    turnVoice;

  // One consumer for both transports, so the readout means the same on either.
  const onUsage = (usage: Usage): void =>
    sessionDiagnostics.setUsage(
      usage.total_tokens,
      getEndpoints().chat_model_context_window ?? null,
    );

  const turnWiring = createDispatcher({
    onTurnDropped: deps.onTurnDropped,
    presenceSettings: settings.presenceSettings,
    bus,
    renderer,
    surfaces,
    reasoning,
    getEndpoints,
    getGuardrails,
    getConfig: () => config.get(),
    getSecret: (name) => config.secrets.get(name),
    getFetch: () => selectFetch(),
    onUsage,
    chatHistoryStore,
    signalHistoryStore,
    contextHistory,
    overheardStore,
    agentSettings: settings.agentSettings,
    contextWordingSettings: settings.contextWordingSettings,
    getCardText: deps.getCardText,
    guardrailsSettings: settings.guardrailsSettings,
    toolPanelsSettings: settings.toolPanelsSettings,
    dominantHandSettings: settings.dominantHandSettings,
    activeHours: phase1.activeHours,
    hold: deps.hold,
    oneVoiceSettings: settings.oneVoiceSettings,
    proactiveSettings: settings.proactiveSettings,
    scheduleSettings: settings.scheduleSettings,
    screenshotSettings: settings.screenshotSettings,
    screenCapturer: deps.screenCapturer,
    contextProviders: deps.contextProviders,
    voice,
    turnLog,
    previousTurn,
    quotedTurn,
    webSocketTurns,
    webSocketClient: webSocketClient ?? null,
    getVocabulary: () => vocabulary!.vocabulary(),
    windowTools: deps.windowTools,
    onTurnClosed: deps.onTurnClosed,
    addressedTo: deps.addressedTo,
    openSettings: deps.openSettings,
    turnNotice: deps.turnNotice,
    showVoiceError: voiceErrorDwell.show,
    appendTurnRecord: (record) => appendRecord(record),
    candidates: phase1.candidates,
    isDeferringProactive: deps.isDeferringProactive,
    register,
  });
  const { dispatcher, guardrails, pacer, turnFeed } = turnWiring;
  onAudioOwed = turnWiring.toolPanels.speechOwed;

  if (!phase1.bound) {
    const sttVad = await voice.createSttEngine();
    voiceInput.setStt(sttVad);
  }
  ensureActive();
  applyAvatar({
    cfg,
    renderer,
    vrmSelection,
  });
  // The refresh re-uploads missing user voices, so it runs on the migrated ids.
  void migrateVoiceIds().finally(refreshVoiceList);
  await loadVrmSerialized(vrmSelection.getActive().url);
  ensureActive();

  return {
    voice,
    turns: {
      identity: (turnId) => {
        const current = turnLog.current();
        if (!webSocketTurns.isOpened(turnId) && current !== null && String(current.id) === turnId) {
          return { turn_id: turnId, event_name: current.trigger.event_name };
        }
        return webSocketTurns.identity(turnId);
      },
      isUnsolicited: (turnId) =>
        isWebSocketApi(getEndpoints().chat_api) && !webSocketTurns.isOpened(turnId),
      signals: (line) => {
        const current = turnLog.current();
        if (current === null || line.turn_id !== String(current.id)) return [];
        // A reminder's line carries the time-sensitive mark in place of its turn's event name.
        const { event_name } = current.trigger;
        const isOwn =
          line.event_name === event_name || event_name === SIGNALS_TIME_SENSITIVE_EVENT_NAME;
        return isOwn ? (signalsOf(current.trigger) ?? []) : [];
      },
    },
    submitUser: skillTurns.submit,
    dispatcher,
    guardrails,
    pacer,
    chatHistoryStore,
    getCardText: deps.getCardText,
    setPeek: turnWiring.setPeek,
    setSources: turnWiring.setSources,
    setProactiveSource: turnVoice.setProactiveSource,
    setStrolling: turnVoice.setStrolling,
    bindDozing: turnVoice.bindDozing,
    onTurnAdmitted: turnWiring.onTurnAdmitted,
    setAvailability: turnWiring.setAvailability,
    isToolsActive: () => turnWiring.toolPanels.isActive(),
    start: () => dispatcher.start(),
    submitVoice: unifiedVoice.segment,
    bargeIn: () => {
      unifiedVoice.bargeIn();
      voice.bargeIn();
    },
    async connect(hooks) {
      const published = createVocabulary({
        getConfig: config.get,
        getEndpoints,
        endpointsSettings: settings.endpointsSettings,
        motionCatalog: hooks.motionCatalog,
        getPosture: dispatcher.getPosture,
        onPosture: dispatcher.onPosture,
        canResolveEmotion: renderer.canResolveEmotion,
        onVrmLoaded: phase1.vrm.onVrmLoaded,
        voiceSchemaStore: speaker.voiceSchemaStore,
      });
      vocabulary = published;
      register(published.dispose);
      // The socket advertises the same vocabulary the tools declare; it diffs before it sends.
      register(published.subscribe(() => webSocketClient?.sendVocabulary()));
      if (webSocketClient) {
        register(connectPlayback({ socket: webSocketClient, previousTurn }));
        register(wireAskSession({ socket: webSocketClient, asks: deps.asks }));
        register(
          wireBackendCommands({
            socket: webSocketClient,
            surfaces,
            isBusy: () => dispatcher.inFlight() !== null,
          }),
        );
        register(
          connectWebSocketTransport({
            socket: webSocketClient,
            tools: createClientToolRegistry(deps.windowTools ?? []),
            turnOutput: voice.turnOutput,
            webSocketTurns,
            delegations,
            delegationHistory,
            turnFeed,
            appendTurnRecord: (record) => appendRecord(record),
            appendTranscript: (entry) => chatHistoryStore.append(entry),
            addressedTo: deps.addressedTo,
            signalHistory: signalHistoryStore,
            reportSpokeText: (turnId, spoke) => turnLog.setSpokeText(turnId, spoke),
            hold: deps.hold,
            onUsage,
            log,
          }),
        );
      }
      ensureActive();
      // Queued speech outlives cancel(), so both cuts stop the WebSocket turns and interrupt speech too.
      const cutPlayback = (): string[] => {
        const cut = webSocketTurns.cut();
        voice.speechPlayback.interrupt();
        return cut;
      };
      // The stop button and the panel's session reset share this path.
      const stopTurn = (): string[] => {
        dispatcher.cancel();
        return cutPlayback();
      };
      // Step aside and the lock abort the running turn but keep the Waiting list and the Focus queue.
      const cutTurn = (): string[] => {
        dispatcher.cancel({ keepWaiting: true });
        return cutPlayback();
      };
      wireStopButton({
        onStop: (cb) => {
          surfaces.onStop(cb);
          register(phase1.onStopTurns(cb));
        },
        stopTurn,
        socket: webSocketClient,
        log,
      });
      surfaces.onSubmit((text, images, threads, skill, files) => {
        skillTurns.submit(text, images, undefined, threads, skill, files);
        hooks.onSubmit();
      });
      surfaces.onComposingChange((composing) => renderer.setAttentionPhase("composing", composing));
      return { vocabulary: published, stopTurn, cutTurn };
    },
  };
}
