/** Pet window's config-derived bootstrap: runs the turn core and the pet-only wirings in order and drains their teardowns. */
import {
  type CharacterAvailability,
  createCharacterAvailability,
} from "../ambient/availability/character-availability";
import { createGestureGate } from "../ambient/liveliness/gesture-gate";
import { prefersReducedMotion, type Tier1Engine } from "../ambient/liveliness/tier1";
import type { Sitter } from "../ambient/locomotion/sitter";
import { resolveUserFileSrcSync } from "../config/asset-url";
import type { AppConfig } from "../config/load";
import { STT_API_KEY_SECRET } from "../config/secrets";
import { isChatConfigured } from "../dispatcher/backend/backend-caller";
import type { BusEnvelope } from "../dispatcher/core/event-bus";
import type { Guardrails } from "../dispatcher/core/guardrails";
import type { Dispatcher } from "../dispatcher/dispatcher";
import {
  type WindowActiveHours,
  wireFocusVoiceQuestion,
  wireNextBlock,
} from "../features/active-hours";
import { createAddressedProducer } from "../features/addressed";
import { wireAskPerformance } from "../features/ask";
import type { CharacterMenuHost } from "../features/character-menu";
import type { Entrance } from "../features/entrance";
import { wireFillerPreview } from "../features/filler-preview";
import {
  createDropCue,
  createPetLocalAccessClient,
  type PetLocalAccessClient,
  wirePetFileDrop,
} from "../features/local-access";
import { wireNoticingQuestion } from "../features/noticing";
import { wirePlayful } from "../features/playful";
import type { RefusedShortcutBridge } from "../features/push-to-talk";
import { createAgentConnected } from "../features/quick-controls";
import { wireRelationShift } from "../features/relation-shift";
import { wireRelations } from "../features/relations";
import { wireGotIt } from "../features/reminders";
import {
  createLoginItem,
  loginQuestionIntroduced,
  wireLoginQuestion,
} from "../features/start-at-login";
import {
  createScreenLock,
  createStepAsideClient,
  createSuspension,
  type EffectiveHold,
} from "../features/step-aside";
import { wireThingsPointer, wireThingsToDo } from "../features/things-to-do";
import type { ThreadReactionDeps } from "../features/threads";
import { threadEventId } from "../features/threads";
import { createUserTurnDone } from "../features/unified";
import { onAvatarRpc, respondAvatarRpc } from "../io/bridge/inbox/avatar-rpc";
import { bindMainPreset } from "../io/bridge/inbox/preset-ids";
import type {
  CharacterAddressed,
  SettingsBridge,
  UserTurnDone,
  UserTurnRouted,
} from "../io/bridge/settings-bridge";
import type { ClientTool } from "../io/chat/tools/client-tools";
import { selectFetch } from "../io/http/select-fetch";
import { createMcpHost } from "../io/mcp-host/mcp-host";
import { watchSkillCommands } from "../io/mcp-host/skill-commands";
import type { ThreadsClient } from "../io/threads/threads-client";
import { threadsWaitingProvider } from "../io/threads/threads-waiting";
import type { ScreenCapturer } from "../io/window/capture/screen-source-provider";
import { listenCurrentWindowBlur } from "../io/window/current-window";
import { subscribeFileDrop } from "../io/window/file-drop/file-drop";
import { createFrontmostTracker } from "../io/window/frontmost-tracker";
import type { ReadFootprint } from "../io/window/geometry/footprint";
import type { ShortcutBinding } from "../io/window/pet/shortcut-registry";
import type { SummonHotkey } from "../io/window/pet/summon-hotkey";
import { subscribeOsEvent } from "../io/window/tauri-listen";
import { createLogger } from "../logger";
import { createActiveMood } from "../settings/mood/active-mood";
import type { ClickThroughSettings } from "../settings/panels/click-through-settings";
import type { DelegationChipSettingsStore } from "../settings/panels/delegation-chip-settings";
import type { MessageWindowMode } from "../settings/panels/message-window-settings";
import type { SettingsFocus, SettingsTab } from "../settings/panels/settings-tabs";
import {
  presetIdForWindow,
  readPresetList,
  readPresetName,
} from "../settings/preset/active-preset";
import { readOpenPresetIds } from "../settings/preset/pet-windows";
import { readRelationLines } from "../settings/relations/relation-lines";
import { subscribeUserCloseness, userCloseness } from "../settings/relations/user-closeness";
import type { UnifiedShown } from "../settings/unified/unified-shown";
import { currentOs, isMacOS, isTauri } from "../tauri-env";
import type { StatusLabel } from "../ui/chips/status-label";
import type { TurnNoticeStore } from "../ui/chips/turn-notice";
import { t } from "../ui/i18n";
import type { BubbleLook } from "../ui/message/speech-bubble";
import { maybeShowFirstRunHint } from "../ui/notices/first-run-hint";
import { wireIngressDeadNotice } from "../ui/notices/ingress-dead-notice";
import { wireMainOnly } from "./controls/wire-main-only";
import { wirePetMenu } from "./controls/wire-pet-menu";
import { wirePetShortcuts } from "./controls/wire-pet-shortcuts";
import { wireDndRoot } from "./dnd/wire-dnd-root";
import { wireLetters } from "./pet-windows/wire-letters";
import { wireSideWindows } from "./pet-windows/wire-side-windows";
import { quickControlsConfigDefaults } from "./settings/config-defaults";
import { wireMotionCatalog } from "./settings/wire-motion-catalog";
import { createPetHold } from "./stage/pet-hold";
import { claimEntranceLaunch, planEntrance, wireEntrance } from "./stage/wire-entrance";
import { wireFocusChair } from "./stage/wire-focus-chair";
import { wireStageGestures } from "./stage/wire-gestures";
import { wireLocomotion } from "./stage/wire-locomotion";
import { wireMood } from "./stage/wire-mood";
import { wirePetSenses } from "./stage/wire-pet-senses";
import { wireSettingsVisit } from "./stage/wire-settings-visit";
import { wirePeek } from "./stage/wire-summon";
import { wireWindowGeometry } from "./stage/wire-window-geometry";
import { type TurnCoreCollaborators, type TurnCorePhase1, wireTurnCore } from "./turn/turn-core";
import type { VocabularyWiring } from "./turn/vocabulary/wire-vocabulary";
import { wireVoiceNotices } from "./turn/voice/wire-voice-notices";
import type { VoicePipeline } from "./turn/voice/wire-voice-pipeline";
import { wireCard } from "./turn/wire-card";
import { wireFirstConversation } from "./turn/wire-first-conversation";
import { wireGreeting } from "./turn/wire-greeting";
import { wirePetSources } from "./turn/wire-pet-sources";
import { wirePetTools } from "./turn/wire-pet-tools";
import { wireStateReader } from "./turn/wire-state-reader";

const log = createLogger("bootstrap");

/** The modules the pet bootstrap and its turn core compose; a test substitutes them to stop after its own step. */
export interface BootstrapCollaborators extends TurnCoreCollaborators {
  wireTurnCore?: typeof wireTurnCore;
}

/** The pet window's own handles, on top of what the chat turn reads. */
interface Phase1Handles extends TurnCorePhase1 {
  bound?: boolean;
  activeHours: TurnCorePhase1["activeHours"] &
    Pick<WindowActiveHours, "subscribeBreakEnded" | "subscribeFocusEnded">;
  /** The window's Threads client, feeding the two tools and the waiting line; null outside main. */
  threads: ThreadsClient | null;
  /** Reads where she stands on screen, in screen points. */
  footprint: ReadFootprint;
  ambient: Tier1Engine;
  /** Ignores the plain wheel's zoom while `isLocked` holds. */
  lockWheelZoom(isLocked: () => boolean): void;
  screenCapturer: ScreenCapturer;
  root: HTMLElement;
  stage: HTMLElement;
  /** Opens the settings window on a page, on the main character or this window's own. */
  openSettings(page?: SettingsTab, focus?: SettingsFocus): void;
  /** The status label's failed-turn notice. */
  turnNotice: TurnNoticeStore;
  /** Draws the noticing feature's notebook. */
  statusLabel: Pick<StatusLabel, "setNoticing">;
  /** Subscribes to resets the preset's other windows announce. */
  onSessionReset(cb: (presetId: string) => void): () => void;
  /** Subscribes to the Connection tab's connect for this preset. */
  onFirstConversationConnected(cb: () => void): () => void;
  /** Subscribes to the General tab's request to replay the first conversation for this preset. */
  onFirstConversationReplay(cb: () => void): () => void;
  /** Emits this window's replies that named another open character, once their playback ended. */
  emitCharacterAddressed(event: CharacterAddressed): void;
  /** Subscribes to the replies another character addressed to this preset. */
  onCharacterAddressed(cb: (event: CharacterAddressed) => void): () => void;
  /** Whether the unified chat window is shown; main opens and closes it on this. */
  unifiedShown: UnifiedShown;
  /** Which side draws her chat: her own bubble or the message window. */
  getMode(): MessageWindowMode;
  /** Emits that this preset's user turn for a send id is over, or never started. */
  emitUserTurnDone(event: UserTurnDone): void;
  /** What the Character menu reaches outside this window's stores. */
  menuHost: CharacterMenuHost;
  /** Starts the pet window's Allow all commands snapshot feed once preset binding is ready. */
  startAllCommands?: (client: PetLocalAccessClient) => void;
  /** This window's per-label Click-through flag. */
  clickThroughSettings: ClickThroughSettings;
  /** This window's side of the Character menu window's channel. */
  characterMenu: Pick<SettingsBridge, "emitCharacterMenu" | "onCharacterMenu">;
  /** Subscribes to the unified chat window's messages routed to a preset. */
  onUserTurnRouted(cb: (event: UserTurnRouted) => void): () => void;
  /** Subscribes to every settings window's stage spot. */
  onSettingsStage: SettingsBridge["onSettingsStage"];
  /** Subscribes to the settings window's Relations slider previews for this preset. */
  onRelationPreview: SettingsBridge["onRelationPreview"];
  /** Subscribes to the settings window's Try presses for this preset. */
  onFillerPreview: SettingsBridge["onFillerPreview"];
  /** Subscribes to the settings window's Stop presses for this preset. */
  onFillerPreviewStop: SettingsBridge["onFillerPreviewStop"];
  /** Answers one Try press to the settings window of this preset. */
  emitFillerPreviewEnded: SettingsBridge["emitFillerPreviewEnded"];
  /** Receives one Try press at once, before anything else. */
  emitFillerPreviewReceived: SettingsBridge["emitFillerPreviewReceived"];
  /** Asks every settings window to send its stage spot again. */
  emitSettingsStageAsk: SettingsBridge["emitSettingsStageAsk"];
  /** Main's side of the push-to-talk refusal channel. */
  pushToTalkBridge: RefusedShortcutBridge;
  /** Settles once this window's bridge listeners are in place. */
  bridgeListening: SettingsBridge["listening"];
  /** The modules the turn core composes; a test substitutes them to stop after tool composition. */
  bootstrapCollaborators?: BootstrapCollaborators;
  isDisposed(): boolean;
}

export interface ConfiguredBootstrapHandles {
  restoreSignals: (env: BusEnvelope) => void;
  voice: VoicePipeline;
  dispatcher: Dispatcher;
  guardrails: Guardrails;
  summonHotkey: SummonHotkey;
  pushToTalk: ShortcutBinding;
  vocabulary: VocabularyWiring;
  /** The seat transitions — the dev perch plays its sit-down through it. */
  sitter: Pick<Sitter, "sitDown">;
  /** The avatar executor and her seat, which Thread reactions read. */
  locomotion: Pick<ReturnType<typeof wireLocomotion>, "getAvatarExecutor" | "armedSit">;
  /** The tools beside generate_express: yui_run, yui_read_file, yui_search_files, yui_write_file, yui_edit_file and yui_exec, yui_look_screen in every Tauri pet window, and body_action in main; none outside Tauri. */
  windowTools: readonly ClientTool[];
  /** Cancels the in-flight turn, cuts the outstanding WebSocket turns and stops the queued speech. */
  stopTurn: () => void;
  /** Resets the proactive gap, the way a typed submit does. */
  noteInteraction: () => void;
  /** Performs the card's greeting when the running session is empty. */
  greetLocal: () => void;
  /** The fold store the signal chips and the delegation chip share. */
  chipFold: DelegationChipSettingsStore;
  /** A Thread's buffered turn, by Thread id: Thread reactions hold it, fire it, or release it. */
  threadTurn: ThreadReactionDeps["turn"];
  /** This pet window's effective hold: Rest, Step aside, presentation and the lock. */
  hold: EffectiveHold;
  /** The readiness meanings every staging this window runs reads. */
  availability: CharacterAvailability;
  /** Whether the launch Entrance still runs, so a caller leaves her attention alone. */
  isEntranceRunning: () => boolean;
  /** The look her next line begins in, read by the pet window's speech bubble. */
  bubbleLook: () => BubbleLook;
  dispose(): void;
}

export interface ConfiguredBootstrapFactories {
  create(
    cfg: AppConfig,
    phase1: Phase1Handles,
    register: RegisterDisposer,
  ): Promise<Omit<ConfiguredBootstrapHandles, "dispose">>;
}

type RegisterDisposer = (dispose: () => void) => void;

function drain(disposers: Array<() => void>, rethrow: boolean): void {
  let firstError: unknown;
  let failed = false;
  while (disposers.length > 0) {
    try {
      disposers.pop()!();
    } catch (error) {
      if (!failed) firstError = error;
      failed = true;
    }
  }
  if (rethrow && failed) throw firstError;
}

const realFactories: ConfiguredBootstrapFactories = {
  async create(cfg, phase1, register) {
    const { config, renderer, surfaces, settings, bus, root, stage, footprint } = phase1;
    const ensureActive = (): void => {
      if (phase1.isDisposed()) throw new Error("bootstrap disposed during configured construction");
    };
    const {
      agentNotifySettings,
      climbSettings,
      fallSettings,
      entranceSettings,
      hintSettings,
      loginQuestionSettings,
      noticingAskedSettings,
      thingsPointerSettings,
      lastTogetherSettings,
    } = settings;
    const { vrmSelection } = phase1.vrm;

    const frontmostTracker = createFrontmostTracker();
    const unlistenFrontmost = await subscribeOsEvent({ onTick: frontmostTracker.onTick, log });
    if (unlistenFrontmost) register(unlistenFrontmost);

    const relations = wireRelations({
      relationsStore: phase1.conversation.relationsStore,
      presetId: presetIdForWindow(),
      onAvatarRpc,
      respondAvatarRpc,
      register,
    });
    // The shift detector reads the store from here on; the attitude at start-up is its baseline and stages nothing.
    const relationShift = wireRelationShift({
      bus,
      relationsStore: phase1.conversation.relationsStore,
      relationsSwitch: settings.relationsSwitch,
      replacing: relations.replacing,
      onRelationPreview: phase1.onRelationPreview,
      register,
    });
    // The producer needs nothing from the turn core, so it exists before the tools that feed it.
    const addressed = createAddressedProducer({
      transcript: phase1.conversation.chatHistoryStore,
      selfPresetId: presetIdForWindow(),
      selfName: () => readPresetName(presetIdForWindow()),
      emit: phase1.emitCharacterAddressed,
    });
    const mcpHost = createMcpHost();
    register(mcpHost.dispose);
    const sendTools = (): void => {
      phase1.webSocketClient?.sendTools();
    };
    register(mcpHost.subscribe(sendTools));
    register(settings.noticingSettings.subscribe(sendTools));
    register(watchSkillCommands(mcpHost, surfaces.setSkills));
    const stepAside = createStepAsideClient();
    register(stepAside.dispose);
    await stepAside.ready;
    const screenLock = createScreenLock();
    register(screenLock.dispose);
    await screenLock.ready;
    const { hold, away } = createPetHold({
      activeHours: phase1.activeHours,
      stepAside,
      screenLock,
    });
    // Her Ask performance reads the voice pipeline and the stage, so it is wired below, once they exist.
    const { askWindow, asks, artifactWindow } = wireSideWindows({
      bound: phase1.bound,
      surfaces,
      name: phase1.menuHost.name,
      away,
      onSessionReset: phase1.onSessionReset,
      register,
      footprint,
    });
    const localAccess = createPetLocalAccessClient();
    // Main's tool commands act for the preset it binds here; a refused bind leaves them answering the refusal.
    if (isTauri() && phase1.bound !== true) {
      const bindError = await bindMainPreset(presetIdForWindow());
      if (bindError !== null) log.warn("caller_preset.bind_failed", { error: bindError });
    }
    phase1.startAllCommands?.(localAccess);
    const activeMood = createActiveMood({
      store: phase1.conversation.moodStore,
      enabled: () => settings.moodSwitch.get().enabled,
      subscribeEnabled: settings.moodSwitch.subscribe,
    });
    const closenessStores = {
      relations: phase1.conversation.relationsStore,
      relationsSwitch: settings.relationsSwitch,
    };
    // Late-bound: the voice pipeline is built below this wiring.
    let voiceAvailable: () => boolean = () => true;
    const playful = wirePlayful({
      bus,
      isMain: phase1.menuHost.boundId === null,
      settings,
      clickThroughSettings: phase1.clickThroughSettings,
      vrmSelection: phase1.vrm.vrmSelection,
      speakerSelection: phase1.speaker.speakerSelection,
      activeHours: phase1.activeHours,
      stepAside,
      frontmostTracker,
      activeMood,
      closeness: () => userCloseness(closenessStores),
      config,
      renderer,
      availability: () => availability,
      posture: () => dispatcher.getPosture().state,
      speech: {
        speakAsideAndWait: (text, tier) => voice.speechPlayback.speakAsideAndWait(text, tier),
      },
      voiceOn: () => voiceAvailable(),
      surfaces,
    });
    register(playful.dispose);
    const hiddenApp = (app?: string): boolean =>
      settings.noticingSettings.hidesApp(settings.excludedAppsSettings, app);
    // Late-bound: the turn core, stage and Settings visit are built below this reader.
    const stateReader = wireStateReader({
      frontmost: () => frontmostTracker.get(),
      rest: () => phase1.activeHours.rest(),
      mood: activeMood.read,
      relations: () =>
        readRelationLines(
          phase1.conversation.relationsStore.all(),
          presetIdForWindow(),
          readPresetList(),
          settings.relationsSwitch.get().enabled,
        ),
      together: (nowMs) => phase1.conversation.togetherStore.read(nowMs),
      lastTogether: () => lastTogetherSettings.get().at,
      presets: readPresetList,
      openIds: readOpenPresetIds,
      selfId: presetIdForWindow,
      bubbleMode: () => settings.bubbleDisplaySettings.get().mode,
      holding: () => playful.holding(),
      mouth: () => (renderer.isMouthTaped() ? "taped" : null),
      away: hold.awayKind,
      vrm: () => {
        const active = vrmSelection.getActive();
        return { id: active.id, label: active.label ?? active.id };
      },
      threads: phase1.threads,
      footprint,
      floorTolerancePx: () => config.get().avatar.walk.floor_tolerance_px,
      noticing: () => settings.noticingSettings.get(),
      decisionHealth: () => settings.decisionHealthSettings.get(),
      hiddenApp,
    });
    const petTools = wirePetTools({
      bound: phase1.bound === true,
      footprint,
      floorTolerancePx: () => config.get().avatar.walk.floor_tolerance_px,
      settings,
      screenCapturer: phase1.screenCapturer,
      relations: phase1.conversation.relationsStore,
      mood: phase1.conversation.moodStore,
      letters: phase1.conversation.lettersStore,
      targets: relations.targets,
      recordAddressed: addressed.record,
      mcpHost,
      threads: phase1.threads,
      asks,
      name: phase1.menuHost.name,
      state: stateReader.reader,
      vrm: phase1.vrm,
      speaker: phase1.speaker,
      getFillerConfig: () => config.get().filler,
      runAsAgent: playful.runSuppressed,
      localAccess,
      turnNotice: phase1.turnNotice,
      artifactTool: artifactWindow.tool,
    });
    const card = wireCard({
      agentSettings: settings.agentSettings,
      userNameSettings: settings.userNameSettings,
      getEndpoints: phase1.getEndpoints,
      getConfig: () => config.get(),
    });
    const userTurnDone = createUserTurnDone({
      presetId: presetIdForWindow,
      emit: phase1.emitUserTurnDone,
      onTurnClosed: addressed.onTurnClosed,
    });
    // Consume the process launch token even when settings, reduced motion, or suspension skips Entrance;
    // reload/preset-switch re-creations in the same app process must stay on their spot.
    const entranceClaimed =
      isTauri() && phase1.bound !== true ? await claimEntranceLaunch() : false;
    ensureActive();
    const willAttemptEntrance = planEntrance({
      claimed: entranceClaimed,
      entranceSettings,
      hold,
      stage,
      register,
    });
    const motionCatalog = wireMotionCatalog({
      config,
      userMotions: settings.userMotions,
      motionSettings: settings.motionSettings,
      getCloseness: () => userCloseness(closenessStores),
      subscribeCloseness: (cb) => subscribeUserCloseness(closenessStores, cb),
      resolveClipUrl: resolveUserFileSrcSync,
      renderer,
      onMotionPreview: phase1.onMotionPreview,
      isAway: stepAside.isAway,
      register,
    });
    let entrance: Entrance | null = null;
    const createTurnCore = phase1.bootstrapCollaborators?.wireTurnCore ?? wireTurnCore;
    const core = await createTurnCore(cfg, phase1, {
      onTurnDropped: userTurnDone.onTurnDropped,
      getCardText: card.getCardText,
      contextProviders: {
        reader: stateReader.reader,
        getThreadsWaiting: threadsWaitingProvider(phase1.threads),
        getLetters: () =>
          phase1.conversation.lettersStore
            .open()
            .map(({ text, written_at, read_at }) => ({ text, written_at, read_at })),
        hiddenApp,
      },
      screenCapturer: phase1.screenCapturer,
      openSettings: phase1.openSettings,
      turnNotice: phase1.turnNotice,
      windowTools: petTools.tools,
      onTurnClosed: userTurnDone.onTurnClosed,
      addressedTo: addressed.targetOf,
      asks,
      hold,
      readSkill: (call) => mcpHost.skill(call.name, call.pluginId),
      voicePersistence: {
        get: () => settings.sttSettings.get().enabled,
        set: settings.sttSettings.setEnabled,
      },
      isDeferringProactive: () => (entrance ? entrance.isRunning() : willAttemptEntrance),
      collaborators: phase1.bootstrapCollaborators,
      register,
      ensureActive,
    });
    const { voice, dispatcher, guardrails, pacer } = core;
    const agentConnected = createAgentConnected({
      endpointsSettings: settings.endpointsSettings,
      chatKeySettings: settings.chatKeySettings,
      getEndpointDefaults: quickControlsConfigDefaults(config).getEndpointDefaults,
      getDefaultChatApi: quickControlsConfigDefaults(config).getDefaultChatApi,
      isDegraded: () => dispatcher.state() === "degraded",
      webSocketClient: phase1.webSocketClient,
    });
    artifactWindow.bindOffer({
      voice,
      turns: core.turns,
      activeHours: phase1.activeHours,
      surfaces,
    });
    voiceAvailable = voice.voiceAvailable;
    stateReader.bindBody(() => dispatcher.getBodyState());
    stateReader.bindVoice(() => voice.voiceStatus());
    // Native file drops are a desktop feature: the cue rides the stage, and the pills live here until sent.
    if (isTauri()) {
      register(
        wirePetFileDrop({
          subscribeFileDrop,
          client: localAccess,
          surfaces,
          presetIdForWindow,
          cue: createDropCue(stage),
          unifiedShown: phase1.unifiedShown,
          setUnifiedEnabled: (enabled) => settings.unifiedChatSwitch.setEnabled(enabled),
          stopSources: [
            (cb) => {
              surfaces.onStop(cb);
              return undefined;
            },
            (cb) => phase1.onStopTurns(cb),
          ],
          onSessionReset: phase1.onSessionReset,
        }).dispose,
      );
    }
    relationShift.setWithdrawWaiting(dispatcher.withdrawWaiting);
    // Read before the hint sets its flag, so the login question and either notice never share a session.
    const introducedBefore = loginQuestionIntroduced(
      hintSettings.get().enabled,
      thingsPointerSettings.get().enabled,
    );
    const firstRunHint = {
      seen: () => hintSettings.get().enabled,
      markSeen: () => hintSettings.setEnabled(true),
      surfaces,
      hotkey: cfg.hotkeys.summon_global,
      isMac: isMacOS(),
      openSettings: phase1.openSettings,
      t,
    };
    maybeShowFirstRunHint({
      ...firstRunHint,
      chatConfigured: isChatConfigured(phase1.getEndpoints()),
    });

    const peekState = await wirePeek({ bus, register, ensureActive });
    if (peekState) core.setPeek(peekState);
    const peek = {
      active: () => peekState?.active() ?? false,
      exit: () => peekState?.exit() ?? Promise.resolve(),
    };

    core.start();
    const { signalChips, noticingSource, proactiveSource, signalsSource, drainSignals } =
      wirePetSources({
        mount: surfaces.chipColumn,
        signalHistory: phase1.conversation.signalHistoryStore,
        bus,
        config,
        settings,
        dispatcher,
        pacer,
        hold,
        paceFactor: phase1.activeHours.paceFactor,
        onCharacterAddressed: phase1.onCharacterAddressed,
        onUserTurnRouted: phase1.onUserTurnRouted,
        core,
        petTools,
        stateReader,
        threads: phase1.threads,
        chatHistory: phase1.conversation.chatHistoryStore,
        characterName: phase1.menuHost.name,
        candidates: phase1.candidates,
        activeHours: phase1.activeHours,
        agentConnected: () => agentConnected.get(),
        screenCapturer: phase1.screenCapturer,
        subscribeAgentConnected: (cb) => agentConnected.subscribe(cb),
        register,
      });
    const things = wireThingsToDo({
      host: surfaces.popover,
      summonThings: surfaces.summonThings,
      onWindowBlur: listenCurrentWindowBlur,
      userInput: phase1.userInput,
      restSettings: settings.restSettings,
      endpointsSettings: settings.endpointsSettings,
      getEndpoints: phase1.getEndpoints,
      getDefaultChatApi: quickControlsConfigDefaults(config).getDefaultChatApi,
      openSettings: phase1.openSettings,
      log,
      inFlight: () => dispatcher.inFlight() !== null,
      noteInteraction: () => proactiveSource.noteInteraction(),
      setMessageAvailability: (value) => surfaces.setThingsAvailability(value),
    });
    const lettersWindow = wireLetters({
      presetId: phase1.bound ? presetIdForWindow() : null,
      letters: phase1.conversation.lettersStore,
      bus,
      renderer,
      posture: dispatcher.getPosture,
      mount: surfaces.el,
      name: phase1.menuHost.name,
      away,
      openThings: things.open,
      register,
      footprint,
    });
    surfaces.onThingsPick(things.run);
    register(() => things.dispose());
    const { cursor, hitTest, gaze } = wirePetSenses({
      config,
      root,
      stage,
      overlay: surfaces.el,
      renderer,
      clickThroughSettings: phase1.clickThroughSettings,
      settings,
      relationShift,
      register,
    });

    // The saved geometry applies before the faller places the window.
    const windowGeometry = await wireWindowGeometry({ register });

    const locomotion = wireLocomotion({
      bound: phase1.bound,
      bus,
      renderer,
      footprint,
      getConfig: () => config.get(),
      dispatcher,
      hitTest,
      peekActive: peek.active,
      fallSettings,
      climbSettings,
      // The perch and climb loops start behind async imports, so this reads the const below.
      isFree: () => availability.isFree(),
      skipInitialPlace: willAttemptEntrance,
      agentNotifySettings,
      hiddenApp,
      state: stateReader.reader,
      onStrollEnd: (bodyReleased) => {
        if (bodyReleased) voice.resumeThinking();
      },
      windowGeometry: windowGeometry ?? undefined,
      register,
      log,
    });
    petTools.setLocomotion(locomotion);
    stateReader.bindMoving(() => locomotion.getAvatarExecutor()?.isMoving() ?? false);
    const availability = createCharacterAvailability({
      away: hold.away,
      executorBusy: () => locomotion.getAvatarExecutor()?.isBusy() ?? false,
      locomotionHeld: locomotion.held,
      pipelineBusy: dispatcher.isPipelineBusy,
      outstandingSpeech: () => voice.speechPlayback.hasOutstandingSpeech(),
      posture: () => dispatcher.getPosture().state,
      perched: () => renderer.isPerched(),
      peeking: peek.active,
      currentMotion: renderer.getCurrentMotion,
    });
    // A cursor sample reads her availability, so the watch starts once it exists.
    playful.watchCursor(cursor, stage);
    const windowPush = playful.startWindowPush({
      boundId: phase1.menuHost.boundId,
      locomotion,
      peek,
      availability,
      hold,
      footprint,
      hitTest,
    });
    stateReader.bindWindowPush(windowPush.lastPush);
    register(windowPush.dispose);
    core.setStrolling(locomotion.walker);
    core.setAvailability(availability);
    voice.setGestureGate(
      createGestureGate({
        canStartMotion: availability.canStartMotion,
        reducedMotion: prefersReducedMotion,
        random: Math.random,
      }),
    );
    register(voice.onSpeaking(motionCatalog.setSpeaking));
    // On the settings stage her framing is the stage's, so the wheel leaves her zoom alone.
    phase1.lockWheelZoom(locomotion.keepsGeometry);
    wireMood({
      mood: activeMood,
      renderer,
      register,
    });
    entrance = willAttemptEntrance
      ? wireEntrance({
          stage,
          renderer,
          locomotion,
          hitTest,
          gaze,
          bus,
          hold,
          subscribePipelineBusy: dispatcher.subscribePipelineBusy,
          onUtteranceStart: voice.onUtteranceStart,
          getConfig: () => config.get().avatar.entrance,
          // The process launch token was already claimed before wireTurnCore so the stage could hide early.
          claimLaunch: async () => true,
          register,
        })
      : null;
    entrance?.reserve();
    const settingsVisit = wireSettingsVisit({
      boundId: phase1.menuHost.boundId,
      onSettingsStage: phase1.onSettingsStage,
      emitSettingsStageAsk: phase1.emitSettingsStageAsk,
      bridgeListening: phase1.bridgeListening,
      locomotion,
      peek,
      availability,
      isEntranceRunning: () => entrance?.isRunning() ?? false,
      renderer,
      hitTest,
      getStageConfig: () => config.get().avatar.stage,
      activeMood,
      onAngryStay: windowPush.onSettingsOpenedAngry,
      register,
    });
    stateReader.bindPlace(settingsVisit.place);
    const focusChair = wireFocusChair({
      activeHours: phase1.activeHours,
      availability,
      renderer,
      stage,
      voice,
      onTurnAdmitted: core.onTurnAdmitted,
      bus,
      gaze,
      getConfig: () => config.get(),
      fillerSettings: settings.fillerSettings,
      isEntranceRunning: () => entrance?.isRunning() ?? false,
      isToolsActive: core.isToolsActive,
      register,
    });
    stateReader.bindDoze(focusChair.doze);
    core.bindDozing(focusChair.isDozing);
    focusChair.onAwake(voice.wake);
    register(
      wireFillerPreview({
        boundId: phase1.menuHost.boundId,
        bridge: {
          onFillerPreview: phase1.onFillerPreview,
          onFillerPreviewStop: phase1.onFillerPreviewStop,
          emitFillerPreviewEnded: phase1.emitFillerPreviewEnded,
          emitFillerPreviewReceived: phase1.emitFillerPreviewReceived,
        },
        speech: voice.speechPlayback,
        voice,
        settings,
        isAway: hold.away,
        availability,
        renderer,
      }).dispose,
    );

    await wireStageGestures({
      stage,
      bus,
      renderer,
      getConfig: () => config.get(),
      getCloseness: () =>
        userCloseness({
          relations: phase1.conversation.relationsStore,
          relationsSwitch: settings.relationsSwitch,
        }),
      drainSignals,
      pressWokeFromDeep: focusChair.pressWokeFromDeep,
      hitTest,
      locomotion,
      cameraSettings: settings.cameraSettings,
      register,
    });
    ensureActive();
    const askPerformance = wireAskPerformance({
      window: askWindow,
      name: phase1.menuHost.name,
      renderer,
      voice,
      surfaces,
      settings,
      config,
      drag: locomotion.drag,
      walker: locomotion.walker,
      availability,
      isInTurnReactionFree: availability.isInTurnReactionFree,
      isInTurnBodyFree: availability.isInTurnBodyFree,
    });
    asks.setPerformance(askPerformance);
    register(askPerformance.dispose);

    const { summonHotkey, pushToTalk } = wirePetShortcuts({
      bound: phase1.bound,
      surfaces,
      bus,
      resume: stepAside.resume,
      peek,
      summonAccelerator: cfg.hotkeys.summon_global,
      isInputBlocked: () => entrance?.isRunning() ?? false,
      getEndpoints: phase1.getEndpoints,
      getSttApiKey: () => config.secrets.get(STT_API_KEY_SECRET),
      voiceInputStatus: phase1.voiceInputStatus,
      core,
      proactiveSource,
      turnNotice: phase1.turnNotice,
      openSettings: phase1.openSettings,
      log,
      pushToTalkSettings: settings.pushToTalkSettings,
      getPushToTalk: phase1.getPushToTalk,
      bridge: phase1.pushToTalkBridge,
      register,
    });
    // Main alone owns the unified chat window and the tray; a bound pet window never touches them.
    if (phase1.bound !== true) {
      wireMainOnly({
        register,
        unifiedShown: phase1.unifiedShown,
        activeHours: phase1.activeHours,
        restSettings: settings.restSettings,
        stepAside,
        stepAsidePresentationsSettings: settings.stepAsidePresentationsSettings,
        log,
        footprint,
      });
    }
    // Every pet window marks its root: do-not-disturb stills the urgent chip pulse.
    register(wireDndRoot({ dnd: phase1.activeHours.dnd, root: document.documentElement }));
    register(wireIngressDeadNotice({ surfaces, t }));
    const { vocabulary, stopTurn, cutTurn } = await core.connect({
      onSubmit: () => {
        proactiveSource.noteInteraction();
      },
      motionCatalog,
    });
    // Away or locked: cut the turn, hold locomotion, fade out and suspend; Resume undoes each.
    register(
      createSuspension({
        hold,
        frameLoop: { suspend: () => renderer.suspend(), resume: () => renderer.resume() },
        locomotion: { hold: (holder, on) => locomotion.hold(holder, on) },
        cutTurn: () => {
          cutTurn();
        },
        stage: {
          leave: () => stage.classList.add("is-away"),
          arrive: () => stage.classList.remove("is-away"),
        },
      }).dispose,
    );
    if (entrance) {
      void entrance.start().catch((err) => {
        log.warn("entrance_start_failed", { error: String(err) });
      });
    }
    const greeting = wireGreeting({
      onSessionReset: phase1.onSessionReset,
      presetId: presetIdForWindow(),
      stopTurn: () => void stopTurn(),
      transcript: phase1.conversation.chatHistoryStore,
      getCard: card.getCard,
      userName: card.userName,
      speak: voice.turnOutput.speak,
    });
    register(greeting.dispose);
    wirePetMenu({
      register,
      stage,
      surfaces,
      unifiedShown: phase1.unifiedShown,
      host: phase1.menuHost,
      renderer,
      locomotion,
      config,
      bridge: phase1.characterMenu,
      activeHours: phase1.activeHours,
      relationShift,
      settings,
      stepAside: stepAside.stepAside,
      clickThrough: phase1.clickThroughSettings,
      voiceInputStatus: phase1.voiceInputStatus,
      openSettings: phase1.openSettings,
      vrm: phase1.vrm,
      speaker: phase1.speaker,
      conversation: phase1.conversation,
      webSocketClient: phase1.webSocketClient,
      threads: phase1.threads,
      letters: phase1.conversation.lettersStore,
      openLetters: lettersWindow.open,
      stopTurn: () => void stopTurn(),
      clearLocalAccess: () => localAccess.clearCaller(),
      playful,
      openThings: things.open,
      notice: phase1.turnNotice,
      noticing: noticingSource,
      frontApp: frontmostTracker.lastApp,
      subscribeFrontApp: frontmostTracker.subscribe,
      agentConnected,
      getFetch: selectFetch,
      statusLabel: phase1.statusLabel,
    });
    register(
      wireFirstConversation({
        ...firstRunHint,
        onFirstConversationConnected: phase1.onFirstConversationConnected,
        onFirstConversationReplay: phase1.onFirstConversationReplay,
        onUtteranceEnd: voice.onUtteranceEnd,
        greetLocal: greeting.greetLocal,
        transcript: phase1.conversation.chatHistoryStore,
        isBusy: () => !availability.isConversationFree(),
        submitGuide: phase1.userInput.submitGuide,
      }).dispose,
    );
    const isFreeForNotice = (): boolean => availability.isConversationFree() && !hold.held();
    const isChatOnBubble = (): boolean =>
      phase1.getMode() === "docked" && !phase1.unifiedShown.get();
    if (isTauri() && phase1.bound !== true) {
      const loginItem = createLoginItem();
      const loginQuestion = wireLoginQuestion({
        surfaces,
        loginItem,
        os: currentOs(),
        introducedBefore,
        asked: () => loginQuestionSettings.get().enabled,
        markAsked: () => loginQuestionSettings.setEnabled(true),
        isFree: isFreeForNotice,
        isChatOnBubble,
        openSettings: phase1.openSettings,
      });
      register(loginQuestion.dispose);
      register(
        wireNoticingQuestion({
          surfaces,
          loginQuestion,
          noticingOn: () => settings.noticingSettings.get().enabled,
          asked: () => noticingAskedSettings.get().enabled,
          markAsked: () => noticingAskedSettings.setEnabled(true),
          isFree: isFreeForNotice,
          isChatOnBubble,
          openSettings: phase1.openSettings,
        }).dispose,
      );
    }
    if (phase1.bound !== true) {
      register(
        wireThingsPointer({
          surfaces,
          hintSeen: () => hintSettings.get().enabled,
          seen: () => thingsPointerSettings.get().enabled,
          markSeen: () => thingsPointerSettings.setEnabled(true),
          chatConfigured: () => isChatConfigured(phase1.getEndpoints()),
          isFree: isFreeForNotice,
          isChatOnBubble,
          openList: () => things.open(),
        }).dispose,
      );
    }
    wireVoiceNotices({
      voice,
      surfaces,
      openSettings: phase1.openSettings,
      turnNotice: phase1.turnNotice,
      isUnifiedShown: () => phase1.unifiedShown.get(),
      t,
      register,
    });
    register(
      wireNextBlock({
        bound: phase1.bound === true,
        voice,
        surfaces,
        activeHours: phase1.activeHours,
        restSettings: settings.restSettings,
        log,
      }),
    );
    register(
      wireFocusVoiceQuestion({
        bound: phase1.bound === true,
        surfaces,
        activeHours: phase1.activeHours,
        restSettings: settings.restSettings,
        voiceAvailable: voice.voiceAvailable,
        mayAsk: () =>
          availability.isConversationFree() && !hold.suspended() && !phase1.unifiedShown.get(),
        onMayAsk: (cb) => {
          const offs = [
            dispatcher.subscribePipelineBusy((busy) => {
              if (!busy) cb();
            }),
            voice.onUtteranceEnd(() => cb()),
            phase1.unifiedShown.subscribe(() => cb()),
            hold.subscribe(() => cb()),
          ];
          return () => {
            for (const off of offs) off();
          };
        },
        log,
      }),
    );
    register(wireGotIt({ voice, surfaces }));
    register(voice.onSentenceStart(() => phase1.ambient.trigger("sentence_start")));

    return {
      restoreSignals: signalsSource.restore,
      voice,
      dispatcher,
      guardrails,
      summonHotkey,
      pushToTalk,
      vocabulary,
      sitter: locomotion.sitter,
      locomotion,
      windowTools: petTools.tools,
      stopTurn,
      noteInteraction: () => proactiveSource.noteInteraction(),
      greetLocal: greeting.greetLocal,
      chipFold: signalChips.collapsed,
      hold,
      availability,
      isEntranceRunning: () => entrance?.isRunning() ?? false,
      bubbleLook: playful.bubbleLook,
      threadTurn: {
        hold: (id) => signalsSource.hold(threadEventId(id)),
        fire: (ids, byUser) => signalsSource.fireHeld(ids.map(threadEventId), byUser),
        release: (id) => signalsSource.release(threadEventId(id)),
      },
    };
  },
};

export async function createConfiguredBootstrap(
  cfg: AppConfig,
  phase1: Phase1Handles,
  factories: ConfiguredBootstrapFactories = realFactories,
): Promise<ConfiguredBootstrapHandles> {
  const disposers: Array<() => void> = [];
  const register = (dispose: () => void): void => {
    disposers.push(dispose);
  };
  try {
    const configured = await factories.create(cfg, phase1, register);
    return { ...configured, dispose: () => drain(disposers, true) };
  } catch (error) {
    drain(disposers, false);
    throw error;
  }
}
