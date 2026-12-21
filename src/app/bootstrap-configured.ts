/** Pet window's config-derived bootstrap: runs the turn core and the pet-only wirings in order and drains their teardowns. */
import {
  type CharacterAvailability,
  createCharacterAvailability,
} from "../ambient/availability/character-availability";
import { prefersReducedMotion, type Tier1Engine } from "../ambient/liveliness/tier1";
import type { Sitter } from "../ambient/locomotion/sitter";
import { resolveUserFileSrcSync } from "../config/asset-url";
import type { AppConfig } from "../config/load";
import { STT_API_KEY_SECRET } from "../config/secrets";
import { isChatConfigured } from "../dispatcher/backend/backend-caller";
import type { BusEnvelope } from "../dispatcher/core/event-bus";
import type { Guardrails } from "../dispatcher/core/guardrails";
import type { Dispatcher } from "../dispatcher/dispatcher";
import { createAddressedProducer } from "../features/addressed";
import { wireArtifactWindow } from "../features/artifacts";
import {
  askRectBesidePet,
  createAskBridge,
  createAskWindowController,
  createPluginRequest,
  wireAskPerformance,
  wirePetAskWindow,
} from "../features/ask";
import {
  type CharacterMenuHost,
  createCharacterMenuPorts,
  quitApp,
  wireCharacterMenu,
} from "../features/character-menu";
import type { Entrance } from "../features/entrance";
import {
  createDropCue,
  createPetLocalAccessClient,
  execEndMessage,
  type PetLocalAccessClient,
  wirePetFileDrop,
} from "../features/local-access";
import { wirePlayful } from "../features/playful";
import {
  createRefusedShortcut,
  openMicOwnsMic,
  type RefusedShortcutBridge,
  wireShortcutSetting,
} from "../features/push-to-talk";
import { wireRelationShift, wireShiftStaging } from "../features/relation-shift";
import { wireRelations } from "../features/relations";
import { wireSignalChips } from "../features/signals";
import {
  createClickThroughTray,
  createEffectiveHold,
  createScreenLock,
  createStepAsideClient,
  createSuspension,
  type EffectiveHold,
  wireClickThrough,
  wirePresentationHold,
} from "../features/step-aside";
import type { ThreadReactionDeps } from "../features/threads";
import { threadEventId, wireThreadTurns } from "../features/threads";
import { createUserTurnDone, wireUnifiedWindow } from "../features/unified";
import { onAvatarRpc, respondAvatarRpc } from "../io/bridge/inbox/avatar-rpc";
import { bindMainPreset } from "../io/bridge/inbox/preset-ids";
import type {
  CharacterAddressed,
  SettingsBridge,
  UserTurnDone,
  UserTurnRouted,
} from "../io/bridge/settings-bridge";
import type { ClientTool } from "../io/chat/tools/client-tools";
import { createMcpHost } from "../io/mcp-host/mcp-host";
import { watchSkillCommands } from "../io/mcp-host/skill-commands";
import type { ThreadsClient } from "../io/threads/threads-client";
import { threadsWaitingProvider } from "../io/threads/threads-waiting";
import { privacySettingsOpener } from "../io/window/capture/open-screen-settings";
import type { ScreenCapturer } from "../io/window/capture/screen-source-provider";
import { subscribeFileDrop } from "../io/window/file-drop/file-drop";
import { createFrontmostTracker } from "../io/window/frontmost-tracker";
import { createFootprintReader } from "../io/window/geometry/footprint";
import { screenWindow } from "../io/window/geometry/tauri-frame-window";
import { createUnifiedWindowController } from "../io/window/openers/unified-window";
import { createCursorSource } from "../io/window/pet/cursor-source";
import type { ShortcutBinding } from "../io/window/pet/shortcut-registry";
import type { SummonHotkey } from "../io/window/pet/summon-hotkey";
import { subscribeOsEvent } from "../io/window/tauri-listen";
import { createLogger } from "../logger";
import { mergeScreen } from "../settings/capture/screen-settings";
import { createActiveMood } from "../settings/mood/active-mood";
import type { ClickThroughSettings } from "../settings/panels/click-through-settings";
import type { DelegationChipSettingsStore } from "../settings/panels/delegation-chip-settings";
import type { SettingsFocus, SettingsPage } from "../settings/panels/settings-pages";
import {
  presetIdForWindow,
  readPresetList,
  readPresetName,
} from "../settings/preset/active-preset";
import { readOpenPresetIds, windowLabel } from "../settings/preset/pet-windows";
import { readRelationLines } from "../settings/relations/relation-lines";
import { subscribeUserCloseness, userCloseness } from "../settings/relations/user-closeness";
import type { UnifiedShown } from "../settings/unified/unified-shown";
import { createUnifiedWindowSettings } from "../settings/unified/unified-window-settings";
import { isMacOS, isTauri } from "../tauri-env";
import type { TurnNoticeStore } from "../ui/chips/turn-notice";
import { t } from "../ui/i18n";
import { formatAccel } from "../ui/input/format-accel";
import type { BubbleLook } from "../ui/message/speech-bubble";
import { maybeShowFirstRunHint } from "../ui/notices/first-run-hint";
import { wireIngressDeadNotice } from "../ui/notices/ingress-dead-notice";
import { localAccessBlockedNotice } from "../ui/notices/local-access-blocked";
import { wireDndRoot } from "./dnd/wire-dnd-root";
import { wireTrayDnd } from "./dnd/wire-tray-dnd";
import { quickControlsConfigDefaults } from "./settings/config-defaults";
import { wireMotionCatalog } from "./settings/wire-motion-catalog";
import { claimEntranceLaunch, shouldAttemptEntrance, wireEntrance } from "./stage/wire-entrance";
import { wireStageGestures } from "./stage/wire-gestures";
import { wireLocomotion } from "./stage/wire-locomotion";
import { wireMood } from "./stage/wire-mood";
import { wireSettingsVisit } from "./stage/wire-settings-visit";
import { wireGaze, wireHitTest, wireReactionMarks } from "./stage/wire-stage";
import { wireGlobalShortcuts, wirePeek } from "./stage/wire-summon";
import { wireWindowGeometry } from "./stage/wire-window-geometry";
import { wireTrayLabels } from "./tray/wire-tray-labels";
import { createPetWindowTools } from "./turn/pet-window-tools";
import { type TurnCoreCollaborators, type TurnCorePhase1, wireTurnCore } from "./turn/turn-core";
import type { VocabularyWiring } from "./turn/vocabulary/wire-vocabulary";
import { wireSynthFailureNotice } from "./turn/voice/wire-synth-failure-notice";
import { wireTtsUnreachableNotice } from "./turn/voice/wire-tts-unreachable-notice";
import type { VoicePipeline } from "./turn/voice/wire-voice-pipeline";
import { wireCard } from "./turn/wire-card";
import { wireFirstConversation } from "./turn/wire-first-conversation";
import { wireGreeting } from "./turn/wire-greeting";
import { wireDispatcherSources } from "./turn/wire-sources";
import { wireStateReader } from "./turn/wire-state-reader";
import { waitingItemsOf } from "./turn/wire-waiting";
import { wireYuiRun } from "./turn/wire-yui-run";

const log = createLogger("bootstrap");

/** The modules the pet bootstrap and its turn core compose; a test substitutes them to stop after its own step. */
export interface BootstrapCollaborators extends TurnCoreCollaborators {
  wireTurnCore?: typeof wireTurnCore;
}

/** The pet window's own handles, on top of what the chat turn reads. */
interface Phase1Handles extends TurnCorePhase1 {
  bound?: boolean;
  /** The window's Threads client, feeding the two tools and the waiting line; null outside main. */
  threads: ThreadsClient | null;
  ambient: Tier1Engine;
  /** Ignores the plain wheel's zoom while `isLocked` holds. */
  lockWheelZoom(isLocked: () => boolean): void;
  screenCapturer: ScreenCapturer;
  root: HTMLElement;
  stage: HTMLElement;
  /** Opens the settings window on a page, on the main character or this window's own. */
  openSettings(page?: SettingsPage, focus?: SettingsFocus): void;
  /** The status label's failed-turn notice. */
  turnNotice: TurnNoticeStore;
  /** Subscribes to resets the preset's other windows announce. */
  onSessionReset(cb: (presetId: string) => void): () => void;
  /** Subscribes to the Connection page's connect for this preset. */
  onFirstConversationConnected(cb: () => void): () => void;
  /** Subscribes to the General page's request to replay the first conversation for this preset. */
  onFirstConversationReplay(cb: () => void): () => void;
  /** Emits this window's replies that named another open character, once their playback ended. */
  emitCharacterAddressed(event: CharacterAddressed): void;
  /** Subscribes to the replies another character addressed to this preset. */
  onCharacterAddressed(cb: (event: CharacterAddressed) => void): () => void;
  /** Whether the unified chat window is shown; main opens and closes it on this. */
  unifiedShown: UnifiedShown;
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
  /** The tools beside generate_express: yui_run, yui_read_file, yui_search_files, yui_write_file, yui_edit_file and yui_exec, and in main body_action and yui_look_screen; none outside Tauri. */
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
    const { config, renderer, surfaces, settings, bus, root, stage } = phase1;
    const footprint = createFootprintReader({
      renderer,
      contentOrigin: () =>
        screenWindow()
          .contentFrame()
          .then(({ x, y }) => ({ x, y })),
    });
    const ensureActive = (): void => {
      if (phase1.isDisposed()) throw new Error("bootstrap disposed during configured construction");
    };
    const {
      proactiveSettings,
      scheduleSettings,
      agentNotifySettings,
      screenSettings,
      screenKnobSettings,
      presenceSettings,
      gazeSettings,
      reactionMarksSettings,
      dominantHandSettings,
      climbSettings,
      fallSettings,
      entranceSettings,
      hintSettings,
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
    register(mcpHost.subscribe(() => phase1.webSocketClient?.sendTools()));
    register(watchSkillCommands(mcpHost, surfaces.setSkills));
    const stepAside = createStepAsideClient();
    register(stepAside.dispose);
    await stepAside.ready;
    const screenLock = createScreenLock();
    register(screenLock.dispose);
    await screenLock.ready;
    const hold = createEffectiveHold({
      rest: {
        get: () => phase1.activeHours.dnd.get().enabled,
        subscribe: (cb) =>
          phase1.activeHours.dnd.subscribe(() => cb(phase1.activeHours.dnd.get().enabled)),
      },
      away: { get: stepAside.get, subscribe: stepAside.subscribe },
      lock: { get: screenLock.get, subscribe: screenLock.subscribe },
    });
    const askBridge = createAskBridge(undefined, { windowKind: "pet" });
    register(askBridge.dispose);
    const askWindow = createAskWindowController({
      presetId: phase1.bound ? presetIdForWindow() : null,
      rect: askRectBesidePet,
      bridge: askBridge,
      away: {
        get: stepAside.isAway,
        subscribe: (cb) => stepAside.subscribe(() => cb(stepAside.isAway())),
      },
    });
    register(askWindow.dispose);
    // Her Ask performance reads the voice pipeline and the stage, so it is wired below, once they exist.
    const asks = wirePetAskWindow({
      surfaces,
      bridge: askBridge,
      window: askWindow,
      name: phase1.menuHost.name,
    });
    register(asks.dispose);
    const artifactWindow = wireArtifactWindow({
      presetId: phase1.bound ? presetIdForWindow() : null,
      chipMount: surfaces.askChipSlot,
      openUrl: async (raw) => {
        const parsed = new URL(raw);
        if (parsed.protocol !== "https:") return;
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("plugin:opener|open_url", { url: parsed.toString() });
      },
      avoid: async () => {
        if (!askWindow.isOpen()) return null;
        const rect = await askRectBesidePet(1);
        return { side: rect.side, rect: { x: rect.x, width: rect.width } };
      },
      away: {
        get: stepAside.isAway,
        subscribe: (cb) => stepAside.subscribe(() => cb(stepAside.isAway())),
      },
    });
    register(artifactWindow.dispose);
    register(phase1.onSessionReset(() => artifactWindow.clearHistory()));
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
      config,
      renderer,
      availability: () => availability,
      speech: { speakAsideAndWait: (text) => voice.speechPlayback.speakAsideAndWait(text) },
      voiceOn: () => voiceAvailable(),
      surfaces,
    });
    register(playful.dispose);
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
    });
    const petTools = createPetWindowTools({
      bound: phase1.bound === true,
      footprint,
      floorTolerancePx: () => config.get().avatar.walk.floor_tolerance_px,
      screen: {
        allowRequests: () => settings.screenshotSettings.get().allowRequests,
        capturer: phase1.screenCapturer,
      },
      relationsEnabled: () => settings.relationsSwitch.get().enabled,
      relations: phase1.conversation.relationsStore,
      mood: phase1.conversation.moodStore,
      moodEnabled: () => settings.moodSwitch.get().enabled,
      targets: relations.targets,
      recordAddressed: addressed.record,
      mcpHost,
      threads: phase1.threads,
      requestPlugin: createPluginRequest({
        asks,
        name: phase1.menuHost.name,
      }),
      run: wireYuiRun({
        stores: settings,
        asks,
        name: phase1.menuHost.name,
        state: stateReader.reader,
        vrm: phase1.vrm,
        speaker: phase1.speaker,
        runAsAgent: playful.runSuppressed,
      }),
      localAccess: {
        client: localAccess,
        asks,
        characterName: phase1.menuHost.name,
        onOsPermissionDenied: () => {
          phase1.turnNotice.show(
            localAccessBlockedNotice(
              privacySettingsOpener("files", { tauri: isTauri(), mac: isMacOS() }),
            ),
          );
        },
        onAccessTimedOut: () => {
          phase1.turnNotice.show({ message: t("local_access.timed_out") });
        },
        onExecEnded: (end) => {
          phase1.turnNotice.show({ message: execEndMessage(end) });
        },
      },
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
    const willAttemptEntrance = shouldAttemptEntrance({
      claimed: entranceClaimed,
      enabled: entranceSettings?.get().enabled ?? true,
      reducedMotion: prefersReducedMotion(),
      suspended: hold.suspended(),
    });
    if (willAttemptEntrance) {
      stage?.classList.add("is-entrance-hidden");
      register(() => stage?.classList.remove("is-entrance-hidden"));
    }
    const closenessStores = {
      relations: phase1.conversation.relationsStore,
      relationsSwitch: settings.relationsSwitch,
    };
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

    core.start();
    const signalChips = wireSignalChips({
      mount: surfaces.chipColumn,
      signalHistory: phase1.conversation.signalHistoryStore,
      register,
    });
    const {
      proactiveSource,
      scheduleSource,
      signalsSource,
      milestoneSource,
      screenSource,
      addressedSource,
      routedUserSource,
      drainSignals,
    } = wireDispatcherSources({
      bus,
      presenceSettings,
      proactiveSettings,
      scheduleSettings,
      agentNotifySettings,
      screenSettings,
      lastTogetherSettings,
      getScreenConfig: () => mergeScreen(config.get().screen, screenKnobSettings.get()),
      pipelineBusy: {
        isBusy: dispatcher.isPipelineBusy,
        subscribe: dispatcher.subscribePipelineBusy,
      },
      pacer,
      hold,
      paceFactor: phase1.activeHours.paceFactor,
      onCharacterAddressed: phase1.onCharacterAddressed,
      onUserTurnRouted: phase1.onUserTurnRouted,
      submitUser: core.submitUser,
      selfPresetId: presetIdForWindow(),
      onSignalArrival: signalChips.onArrival,
      candidates: phase1.candidates,
    });
    core.setSources({ signals: signalsSource, schedule: scheduleSource });
    petTools.setWaiting(() => waitingItemsOf({ dispatcher, signals: signalsSource }));
    core.setProactiveSource(proactiveSource);
    register(proactiveSource.stop);
    register(scheduleSource.stop);
    register(signalsSource.stop);
    register(
      wireThreadTurns({
        threads: phase1.threads,
        level: () => settings.threadTurnsSettings.get().level,
        offer: signalsSource.offer,
        withdraw: signalsSource.withdraw,
      }),
    );
    register(milestoneSource.stop);
    register(screenSource.stop);
    register(addressedSource.stop);
    register(routedUserSource.stop);
    const cursor = createCursorSource({
      getIntervalMs: () => config.get().avatar.hit_test.poll_interval_ms,
    });
    const hitTest = wireHitTest({
      root,
      renderer,
      cursor,
      getConfig: () => config.get().avatar.hit_test,
      passthrough: phase1.clickThroughSettings.get().enabled,
    });
    register(hitTest.stop);
    register(
      wireClickThrough({
        store: phase1.clickThroughSettings,
        hitTest,
        tray: createClickThroughTray(),
      }),
    );
    const gaze = wireGaze({ renderer, gazeSettings, cursor, register });
    wireReactionMarks({ renderer, reactionMarksSettings, dominantHandSettings, register });
    const shiftStaging = wireShiftStaging({
      root,
      stage,
      overlay: surfaces.el,
      renderer,
      relationsSwitch: settings.relationsSwitch,
      register,
    });
    relationShift.setStaging(shiftStaging);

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
      peekActive: () => peekState?.active() ?? false,
      fallSettings,
      climbSettings,
      // The perch and climb loops start behind async imports, so this reads the const below.
      isFree: () => availability.isFree(),
      skipInitialPlace: willAttemptEntrance,
      agentNotifySettings,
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
      peeking: () => peekState?.active() ?? false,
    });
    core.setStrolling(locomotion.walker);
    core.setAvailability(availability);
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
      peek: {
        active: () => peekState?.active() ?? false,
        exit: () => peekState?.exit() ?? Promise.resolve(),
      },
      availability,
      isEntranceRunning: () => entrance?.isRunning() ?? false,
      renderer,
      hitTest,
      getStageConfig: () => config.get().avatar.stage,
      activeMood,
      register,
    });
    stateReader.bindPlace(settingsVisit.place);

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

    const refusedShortcut = createRefusedShortcut();
    const { summonHotkey, pushToTalk } = wireGlobalShortcuts({
      bound: phase1.bound,
      surfaces,
      bus,
      resume: stepAside.resume,
      peek: {
        active: () => peekState?.active() ?? false,
        exit: () => peekState?.exit() ?? Promise.resolve(),
      },
      summonAccelerator: cfg.hotkeys.summon_global,
      isInputBlocked: () => entrance?.isRunning() ?? false,
      onSummonRegisterFailed: (accelerator) => {
        surfaces.beginSpeech();
        surfaces.pushSpeech(t("hotkey.register_failed", { accelerator }));
        surfaces.endSpeech();
      },
      pushToTalk: {
        getEndpoints: phase1.getEndpoints,
        getSttApiKey: () => config.secrets.get(STT_API_KEY_SECRET),
        openMicActive: () => openMicOwnsMic(phase1.voiceInputStatus.get().state),
        submit: (text) => {
          core.submitVoice(text);
          proactiveSource.noteInteraction();
        },
        bargeIn: () => core.bargeIn(),
        onMicError: (code) => {
          phase1.turnNotice.show({ message: t(`voice.error.${code}`) });
        },
        onTranscribeFailed: () => {
          phase1.turnNotice.show({
            message: t("push_to_talk.stt_failed"),
            action: {
              label: t("push_to_talk.open_listening"),
              onClick: () => phase1.openSettings("listening"),
            },
          });
        },
        onHeld: (held) => core.voice.setPushToTalkHeld(held),
        onRegisterFailed: (accelerator) => {
          surfaces.beginSpeech();
          surfaces.pushSpeech(
            t("hotkey.push_to_talk_register_failed", {
              accelerator: formatAccel(accelerator, isMacOS()),
            }),
          );
          surfaces.endSpeech();
        },
        refused: refusedShortcut,
      },
      log,
    });
    register(() => void summonHotkey.dispose());
    register(() => void pushToTalk.dispose());
    register(
      wireShortcutSetting({
        bound: phase1.bound,
        store: settings.pushToTalkSettings,
        getPushToTalk: phase1.getPushToTalk,
        shortcut: pushToTalk,
        refused: refusedShortcut,
        bridge: phase1.pushToTalkBridge,
      }),
    );
    // Main alone owns the unified chat window and the tray; a bound pet window never touches them.
    if (phase1.bound !== true) {
      register(
        wireUnifiedWindow({
          shown: phase1.unifiedShown,
          window: createUnifiedWindowController(createUnifiedWindowSettings()),
        }),
      );
      register(wireTrayDnd({ rest: phase1.activeHours, restSettings: settings.restSettings, log }));
      register(wireTrayLabels({ log }));
      register(
        wirePresentationHold({
          client: stepAside,
          setting: settings.stepAsidePresentationsSettings,
          log,
        }),
      );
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
    const { boundId } = phase1.menuHost;
    const menuWindow =
      boundId === null
        ? ({ label: "main", kind: "main" } as const)
        : ({ label: windowLabel("pet", boundId), kind: "bound" } as const);
    register(
      wireCharacterMenu({
        stage,
        overlay: surfaces.el,
        ...menuWindow,
        name: phase1.menuHost.name,
        renderer,
        locomotion,
        hitTest: () => config.get().avatar.hit_test,
        bridge: phase1.characterMenu,
        isTauri,
        onResisted: playful.handleResisted,
        subscribeRest: phase1.activeHours.subscribeRest,
        subscribeAttitude: relationShift.subscribeShown,
        subscribeHold: playful.quitTake.subscribe,
        onClosed: playful.quitTake.drop,
        ports: createCharacterMenuPorts({
          host: phase1.menuHost,
          stores: settings,
          rest: phase1.activeHours.rest,
          stepAside: stepAside.stepAside,
          clickThrough: phase1.clickThroughSettings,
          attitude: relationShift.shown,
          surfaces,
          voiceInputStatus: phase1.voiceInputStatus,
          openSettings: phase1.openSettings,
          vrm: phase1.vrm,
          speaker: phase1.speaker,
          conversation: phase1.conversation,
          getDefaultChatApi: quickControlsConfigDefaults(config).getDefaultChatApi,
          webSocketClient: phase1.webSocketClient,
          threads: phase1.threads,
          stopTurn: () => void stopTurn(),
          clearLocalAccess: () => localAccess.clearCaller(),
          getResistibleActions: playful.getResistibleActions,
          quitApp,
          quitTake: playful.quitTake,
          notice: phase1.turnNotice,
        }),
      }),
    );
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
    register(
      wireSynthFailureNotice({
        onSynthFailure: voice.onSynthFailure,
        onUtteranceEnd: voice.onUtteranceEnd,
        surfaces,
        openSettings: phase1.openSettings,
        isUnifiedShown: () => phase1.unifiedShown.get(),
        t,
      }).dispose,
    );
    register(
      wireTtsUnreachableNotice({
        onTtsReach: voice.onTtsReach,
        onUtteranceStart: voice.onUtteranceStart,
        onUtteranceEnd: voice.onUtteranceEnd,
        reconnect: voice.reconnectTts,
        surfaces,
        turnNotice: phase1.turnNotice,
        isUnifiedShown: () => phase1.unifiedShown.get(),
        t,
      }).dispose,
    );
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
