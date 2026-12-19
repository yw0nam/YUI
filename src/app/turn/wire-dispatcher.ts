/** Wires the turn feed, the backend caller, guardrails, the pacer and the dispatcher. */
import type { AppConfig } from "../../config/load";
import { CHAT_API_KEY_SECRET } from "../../config/secrets";
import type { EndpointsConfig, Usage } from "../../contract";
import { createBackendCaller as createRealBackendCaller } from "../../dispatcher/backend/backend-caller";
import type { CandidateRecorder } from "../../dispatcher/backend/candidate-recorder";
import type { ContextProviders } from "../../dispatcher/backend/context-builder";
import type { PreviousTurnSlot } from "../../dispatcher/backend/previous-turn";
import { createAddressedChain } from "../../dispatcher/core/addressed-chain";
import type { EventBus } from "../../dispatcher/core/event-bus";
import {
  createGuardrails as createRealGuardrails,
  type Guardrails,
  type GuardrailsConfig,
} from "../../dispatcher/core/guardrails";
import {
  createProactivePacer as createRealProactivePacer,
  type ProactivePacer,
} from "../../dispatcher/core/proactive-pacer";
import { createTurnGate } from "../../dispatcher/core/turn-gate";
import {
  createDispatcher as createRealDispatcher,
  type Dispatcher,
} from "../../dispatcher/dispatcher";
import type { QuotedTurn } from "../../dispatcher/turn/quoted-turn";
import type { TurnLog } from "../../dispatcher/turn/turn";
import { createTurnFeed, type TurnFeed } from "../../dispatcher/turn/turn-feed";
import type { WebSocketTurns } from "../../dispatcher/turn/websocket-turn";
import type { WindowActiveHours } from "../../features/active-hours";
import type { EffectiveHold } from "../../features/step-aside";
import { createToolPanels, type PanelState, wireToolPanels } from "../../features/tool-panels";
import type { ReasoningStore } from "../../io/bridge/reasoning/reasoning-store";
import { readTranscriptAfterBoundary } from "../../io/chat/conversation/chat-history-store";
import { createOverheardReader } from "../../io/chat/conversation/overheard/overheard-reader";
import type { TurnRecord } from "../../io/chat/record/turn-record-log";
import {
  type ClientTool,
  createClientToolRegistry,
  createClientTools,
} from "../../io/chat/tools/client-tools";
import type { ExpressVocabulary } from "../../io/chat/vocabulary/express-vocabulary";
import type { WebSocketClient } from "../../io/chat/websocket/websocket-client";
import { createPresence } from "../../io/presence/presence";
import type { ScreenCapturer } from "../../io/window/capture/screen-source-provider";
import { buildScreenshotBlock } from "../../io/window/capture/screenshot-context";
import type { Renderer } from "../../renderer";
import { createActiveMood } from "../../settings/mood/active-mood";
import type { SettingsFocus, SettingsPage } from "../../settings/panels/settings-pages";
import {
  presetIdForWindow,
  readPresetList,
  readPresetName,
} from "../../settings/preset/active-preset";
import { readOpenPresetEntries, readOpenPresetIds } from "../../settings/preset/pet-windows";
import { readRelationLines } from "../../settings/relations/relation-lines";
import { targetLabels } from "../../settings/relations/relation-targets";
import type { SettingsStores } from "../../settings/settings-stores";
import { applyToolStatus } from "../../ui/chips/status-label";
import type { TurnNoticeStore } from "../../ui/chips/turn-notice";
import type { Surfaces } from "../../ui/surfaces/surfaces";
import { wireGuardrailsOverrides } from "../cross-window/wire-window-sync";
import type { ConversationStores } from "../settings/conversation-stores";
import { createTurnFailureReporter } from "./report-turn-failure";
import type { VoicePipeline } from "./voice/wire-voice-pipeline";

type CreateDeps = Parameters<typeof createRealDispatcher>[0];

type RequiredSources = Required<
  Pick<CreateDeps, "drainSignals" | "drainUrgentSignals" | "restoreSignals" | "onTurnSpoken">
>;

/** The signal buffers and the schedule source the dispatcher reads once they exist. */
export type DispatcherSources = {
  signals: {
    drain: RequiredSources["drainSignals"];
    drainUrgent: RequiredSources["drainUrgentSignals"];
    restore: RequiredSources["restoreSignals"];
  };
  schedule: { markSpoken: RequiredSources["onTurnSpoken"] };
};

export function wireDispatcher(deps: {
  bus: EventBus;
  onTurnDropped?: CreateDeps["onTurnDropped"];
  /** The away threshold this window's presence reads. */
  presenceSettings: SettingsStores["presenceSettings"];
  /** A turn is over — the over edge, or the next begin displacing it. */
  onTurnClosed?: CreateDeps["onTurnClosed"];
  /** The preset a turn's reply was addressed to, recorded on its transcript entry. */
  addressedTo?: (turnId: string) => string | undefined;
  renderer: Renderer;
  surfaces: Pick<
    Surfaces,
    | "showTool"
    | "finishTool"
    | "hideTool"
    | "setToolHidden"
    | "setBusy"
    | "showInputError"
    | "isInputOpen"
    | "beginSpeech"
    | "pushSpeech"
    | "endSpeech"
    | "speechPlayback"
  >;
  reasoning: Pick<ReasoningStore, "append" | "finish" | "interrupt">;
  getEndpoints: () => EndpointsConfig;
  getGuardrails: () => GuardrailsConfig;
  getConfig: () => AppConfig;
  getSecret: (name: string) => Promise<string | undefined>;
  getFetch: () => Promise<typeof globalThis.fetch | undefined>;
  /** The session readout's usage consumer, shared with the WebSocket transport. */
  onUsage: (usage: Usage) => void;
  chatHistoryStore: ConversationStores["chatHistoryStore"];
  signalHistoryStore: ConversationStores["signalHistoryStore"];
  contextHistory: ConversationStores["contextHistory"];
  overheardStore: ConversationStores["overheardStore"];
  relationsStore: ConversationStores["relationsStore"];
  moodStore: ConversationStores["moodStore"];
  togetherStore: ConversationStores["togetherStore"];
  agentSettings: SettingsStores["agentSettings"];
  contextWordingSettings?: SettingsStores["contextWordingSettings"];
  relationsSwitch: SettingsStores["relationsSwitch"];
  moodSwitch: SettingsStores["moodSwitch"];
  /** The assembled card for each turn; absent in a window that sends no card. */
  getCardText?: () => { system: string; postHistory: string } | null;
  guardrailsSettings: SettingsStores["guardrailsSettings"];
  /** The device-wide tool panels switch the panel state follows. */
  toolPanelsSettings: SettingsStores["toolPanelsSettings"];
  /** The character's dominant hand the panel state follows. */
  dominantHandSettings: SettingsStores["dominantHandSettings"];
  /** This pet window's active hours: the scaled proactive gap and what holds her own turns. */
  activeHours: Pick<WindowActiveHours, "gapMs" | "subscribeGap" | "rest">;
  /** The effective hold admission reads: Rest, Step aside, presentation and the lock. */
  hold: Pick<EffectiveHold, "held" | "suspended" | "subscribe">;
  oneVoiceSettings: SettingsStores["oneVoiceSettings"];
  proactiveSettings: Pick<SettingsStores["proactiveSettings"], "get" | "setEnabled">;
  scheduleSettings: Pick<SettingsStores["scheduleSettings"], "get" | "setEnabled">;
  screenshotSettings: SettingsStores["screenshotSettings"];
  screenCapturer: ScreenCapturer;
  contextProviders: Required<Pick<ContextProviders, "getFrontmost">> &
    Pick<ContextProviders, "getThreadsWaiting">;
  voice: Pick<VoicePipeline, "turnOutput" | "speakFailure">;
  turnLog: TurnLog;
  previousTurn: PreviousTurnSlot;
  quotedTurn: Pick<QuotedTurn, "admitted" | "failed">;
  webSocketTurns: WebSocketTurns;
  webSocketClient: WebSocketClient | null;
  getVocabulary: () => ExpressVocabulary;
  /** The tools this window declares beside generate_express; empty outside Tauri. */
  windowTools?: readonly ClientTool[];
  openSettings?: (tab: SettingsPage, focus?: SettingsFocus) => void;
  showVoiceError: (reason: string, message?: string) => void;
  /** The status label's failed-turn notice, posted when no input is open and cleared as a turn starts. */
  turnNotice: Pick<TurnNoticeStore, "show" | "clear">;
  appendTurnRecord: (record: TurnRecord) => void;
  /** Holds self-fired/proactive turns in waiting while true (launch Entrance). */
  isDeferringProactive?: CreateDeps["isDeferringProactive"];
  /** Records one line per self-started candidate when it ended. */
  candidates: CandidateRecorder;
  /** Module factories a test substitutes; defaults are the real ones. */
  collaborators?: {
    createDispatcher?: typeof createRealDispatcher;
    createBackendCaller?: typeof createRealBackendCaller;
    createGuardrails?: typeof createRealGuardrails;
    createProactivePacer?: typeof createRealProactivePacer;
  };
  register: (teardown: () => void) => void;
}): {
  dispatcher: Dispatcher;
  guardrails: Guardrails;
  pacer: ProactivePacer;
  turnFeed: TurnFeed;
  toolPanels: PanelState;
  setPeek(peek: { enter(): Promise<void>; exit(): Promise<void> }): void;
  setSources(sources: DispatcherSources): void;
  /** Binds the window's availability owner, built after the dispatcher it reads. */
  setAvailability(availability: { isInTurnReactionFree(): boolean }): void;
} {
  const {
    bus,
    renderer,
    surfaces,
    reasoning,
    getEndpoints,
    getGuardrails,
    getConfig,
    getSecret,
    getFetch,
    onUsage,
    chatHistoryStore,
    signalHistoryStore,
    contextHistory,
    overheardStore,
    relationsStore,
    moodStore,
    togetherStore,
    agentSettings,
    relationsSwitch,
    moodSwitch,
    getCardText,
    guardrailsSettings,
    toolPanelsSettings,
    dominantHandSettings,
    activeHours,
    hold,
    oneVoiceSettings,
    screenshotSettings,
    screenCapturer,
    contextProviders,
    voice,
    turnLog,
    previousTurn,
    quotedTurn,
    webSocketTurns,
    webSocketClient,
    getVocabulary,
    windowTools,
    openSettings,
    showVoiceError,
    turnNotice,
    appendTurnRecord,
    candidates,
    collaborators,
    register,
  } = deps;
  const createDispatcher = collaborators?.createDispatcher ?? createRealDispatcher;
  const createBackendCaller = collaborators?.createBackendCaller ?? createRealBackendCaller;
  const createGuardrails = collaborators?.createGuardrails ?? createRealGuardrails;
  const createProactivePacer = collaborators?.createProactivePacer ?? createRealProactivePacer;

  // Bound once the availability owner exists; until then no in-turn reaction starts.
  let availabilityRef: { isInTurnReactionFree(): boolean } | null = null;
  const toolPanels = createToolPanels({
    renderer,
    label: surfaces,
    inTurnReactionFree: () => availabilityRef?.isInTurnReactionFree() ?? false,
  });
  // One feed for both transports, so a transport's frames never reach the chip or the
  // reasoning store without an owner naming the turn they belong to.
  const turnFeed = createTurnFeed({
    onToolStatus: (status) => applyToolStatus(surfaces, status),
    reasoning,
    onToolActivity: toolPanels.activity,
    onTurnOver: toolPanels.turnOver,
    onSourceLost: toolPanels.sourceLost,
  });

  // Built per turn from the published vocabulary, so a live edit reaches the next tool schema.
  const turnTools = () => createClientToolRegistry(createClientTools(getVocabulary, windowTools));

  const overheard = createOverheardReader({
    selfPresetId: presetIdForWindow(),
    otherPresetIds: readOpenPresetIds,
    presetName: readPresetName,
    transcriptOf: readTranscriptAfterBoundary,
    cursors: overheardStore,
  });

  const activeMood = createActiveMood({
    store: moodStore,
    enabled: () => moodSwitch.get().enabled,
    subscribeEnabled: moodSwitch.subscribe,
  });

  const backendCaller = createBackendCaller({
    get config() {
      return getEndpoints();
    },
    renderer,
    getApiKey: () => getSecret(CHAT_API_KEY_SECRET),
    getFetch,
    transcript: chatHistoryStore,
    addressedTo: deps.addressedTo,
    signalHistory: signalHistoryStore,
    onUsage,
    turnOutput: voice.turnOutput,
    reportSpokeText: (turnId, spoke) => turnLog.setSpokeText(turnId, spoke),
    turnFeed,
    contextProviders: {
      ...contextProviders,
      getScreenshot: async () => {
        const screenshot = screenshotSettings.get();
        if (!screenshot.enabled) return undefined;
        const capture = await screenCapturer.capture(screenshot.source);
        return buildScreenshotBlock(screenshot, capture ?? undefined);
      },
      getBodyState: () => dispatcher.getBodyState(),
      getPrevious: previousTurn.get,
      getToolSwitches: () => turnTools().switches(),
      getOverheard: overheard.read,
      getRelations: () =>
        readRelationLines(
          relationsStore.all(),
          presetIdForWindow(),
          readPresetList(),
          relationsSwitch.get().enabled,
        ),
      getMood: () => activeMood.read(Date.now()) ?? undefined,
      getTogether: () => togetherStore.read(Date.now()) ?? undefined,
      getOpenCharacters: () => [...targetLabels(readOpenPresetEntries(presetIdForWindow())).keys()],
      getRest: () => activeHours.rest(),
    },
    commitOverheard: overheard.commit,
    contextHistory,
    appendTurnRecord,
    getAgentSettings: () => agentSettings.get(),
    getContextWording: () => deps.contextWordingSettings?.get() ?? {},
    getCardText,
    clientTools: turnTools,
    webSocketTurn: (frame) => webSocketClient?.sendTurn(frame) ?? false,
    webSocketImageRoom: (frame) => webSocketClient?.imageRoom(frame),
    webSocketTurnSize: (frame) => webSocketClient?.turnSize(frame),
    onWebSocketTurnCut: () => webSocketTurns.cut(),
    onWebSocketTurnSent: webSocketTurns.opened,
    webSocketTurns,
    onWebSocketClientNotReady: (cb) =>
      webSocketClient?.onState((state) => {
        if (state.kind !== "ready") cb();
      }) ?? (() => {}),
  });
  const guardrails = createGuardrails(getGuardrails());
  // Read per envelope, so an edited row applies to the next one.
  const addressedChain = createAddressedChain(() => getGuardrails().rate_limit.addressed_chain_max);
  const pacer = createProactivePacer({ getIntervalMs: activeHours.gapMs });
  register(pacer.stop);
  register(activeHours.subscribeGap(() => pacer.noteIntervalChanged()));
  register(wireGuardrailsOverrides({ guardrails, store: guardrailsSettings, getGuardrails }));
  // Dispatcher creation precedes peek wiring, so peek callbacks stay late-bound across that cycle.
  let peekRef: { enter(): Promise<void>; exit(): Promise<void> } | null = null;
  // The sources start after the dispatcher, so its drains and marks stay late-bound across that cycle.
  let sources: DispatcherSources | null = null;
  // One per pet window: release() holds every self-started class but the direct ones while she is away.
  const presence = createPresence({ threshold: () => deps.presenceSettings.get().value });
  register(presence.dispose);
  const reportFailure = createTurnFailureReporter({
    surfaces,
    openSettings,
    turnNotice,
    showVoiceError,
  });
  const dispatcher = createDispatcher({
    bus,
    renderer,
    backendCaller,
    guardrails,
    addressedChain,
    peek: {
      enter: () => peekRef?.enter() ?? Promise.resolve(),
      exit: () => peekRef?.exit() ?? Promise.resolve(),
    },
    peekConfig: () => getConfig().avatar.peek,
    turnLog,
    turnGate: createTurnGate({ enabled: () => oneVoiceSettings.get().enabled }),
    hasOutstandingSpeech: () => voice.turnOutput.hasOutstandingSpeech(),
    isDeferringProactive: deps.isDeferringProactive,
    pacer,
    isDndOn: () => hold.held(),
    isSuspended: () => hold.suspended(),
    isPresent: presence.isPresent,
    drainSignals: () => sources?.signals.drain() ?? [],
    drainUrgentSignals: () => sources?.signals.drainUrgent() ?? [],
    restoreSignals: (env) => sources?.signals.restore(env),
    onTurnSpoken: (env) => sources?.schedule.markSpoken(env),
    candidates,
    onTurnAdmitted: quotedTurn.admitted,
    onTurnDropped: (env, reason) => {
      sources?.signals.restore(env);
      deps.onTurnDropped?.(env, reason);
    },
    onTurnClosed: deps.onTurnClosed,
    onTurnFailed: (turn, reason) => {
      previousTurn.callFailed(turn, reason);
      quotedTurn.failed(turn);
    },
    onUserTurnFailed: (reason, source, detail) => {
      voice.speakFailure(reason);
      reportFailure(reason, source, detail);
    },
  });
  register(() => dispatcher.stop());
  wireToolPanels({
    panels: toolPanels,
    dispatcher,
    enabled: toolPanelsSettings,
    hand: dominantHandSettings,
    register,
  });
  // The end of a hold is a release edge: a Focus that ended while she was suspended speaks then.
  register(
    hold.subscribe(() => {
      if (!hold.suspended()) dispatcher.releaseWaiting();
    }),
  );
  register(
    dispatcher.subscribeBusy((busy) => {
      surfaces.setBusy(busy);
      if (busy) turnNotice.clear();
    }),
  );

  return {
    dispatcher,
    guardrails,
    pacer,
    turnFeed,
    toolPanels,
    setPeek(peek) {
      peekRef = peek;
    },
    setAvailability(availability) {
      availabilityRef = availability;
    },
    setSources(next) {
      sources = next;
    },
  };
}
