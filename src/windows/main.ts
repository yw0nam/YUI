/**
 * YUI bootstrap.
 *
 * Graph:
 *   loadConfig() → createRenderer(mount) → createTier1Engine(renderer)
 *               → createEventBus() + createGuardrails()
 *               → createDispatcher({ bus, guardrails, renderer })
 *               → subscribe sources(timer/idle/user_input + Rust os_event) → dispatcher.start()
 *   io: streamChat(SSE) → express + text stream → renderer / surfaces / tts-pipeline.
 *
 *   - .yui-stage: transparent character stage (drag region). renderer fills with canvas.
 *   - .yui-status: status label — screen watch, capture, voice, and tool state (invisible-by-default).
 *   - .yui-ui:    overlay — speech bubble, text input (invisible-by-default).
 */

import { getCurrentWindow } from "@tauri-apps/api/window";
import { isMacOS, isTauri } from "../tauri-env";
import { applyTextScale } from "../ui/theme/apply-text-scale";
import { applyTheme } from "../ui/theme/apply-theme";
import "../styles.css";
import {
  type ConfiguredBootstrapHandles,
  createConfiguredBootstrap,
} from "../app/bootstrap-configured";
import { wireChipColumn } from "../app/controls/wire-chip-column";
import { wireDevtoolsRequest } from "../app/controls/wire-devtools-request";
import { wireHelpGuide } from "../app/controls/wire-help-guide";
import { wirePetControls } from "../app/controls/wire-pet-controls";
import { wirePetStatusLabel } from "../app/controls/wire-pet-status-label";
import { wirePetThreads } from "../app/controls/wire-pet-threads";
import { wireCrossWindowSync } from "../app/cross-window/wire-cross-window";
import { wireSettingsReload } from "../app/cross-window/wire-window-sync";
import { wireCspViolationLog } from "../app/csp-violation";
import { wireDevGlobals } from "../app/dev/wire-dev-globals";
import { createDisposers } from "../app/disposers";
import { createCharacterName } from "../app/message/character-name";
import { wirePlateName } from "../app/message/wire-plate-name";
import { wirePlateShown } from "../app/message/wire-plate-shown";
import { createPetWindowRole } from "../app/pet-windows/pet-window-role";
import { createWindowStores } from "../app/settings/window-stores";
import { wireAvatarSelection } from "../app/settings/wire-avatar";
import { createPetConfig, wireConfigReload, wireConfigWatch } from "../app/settings/wire-config";
import { wantsPortrait, wirePortrait } from "../app/settings/wire-portrait";
import { wirePresetSwitch } from "../app/settings/wire-preset";
import { showPetBootError } from "../app/stage/show-pet-boot-error";
import { createStageRenderer } from "../app/stage/stage-renderer";
import { wireInputAnchor } from "../app/stage/wire-pet-stage";
import { createSessionResetAnnouncer } from "../app/turn/session-reset-announcer";
import {
  createWebSocketStores,
  publishWebSocketStores,
} from "../app/turn/websocket/websocket-stores";
import { wirePetWebSocket } from "../app/turn/websocket/wire-pet-websocket";
import { CHAT_API_KEY_SECRET, TTS_API_KEY_SECRET } from "../config/secrets";
import { createCandidateRecorder } from "../dispatcher/backend/candidate-recorder";
import { createEventBus } from "../dispatcher/core/event-bus";
import { createUserInputSource } from "../dispatcher/sources/user-input-source";
import { createWindowActiveHours, wireFocusEnded } from "../features/active-hours";
import { openCharacterMenuWindow } from "../features/character-menu";
import { createAllCommandsWire } from "../features/local-access";
import { THINGS_LEADING_BUTTON } from "../features/things-to-do";
import { createMainThreads } from "../features/threads";
import { storePortrait } from "../io/assets/card/card-portrait";
import { appendRecord } from "../io/chat/record/turn-record-log";
import { privacySettingsOpener } from "../io/window/capture/open-screen-settings";
import { resolveScreenCapturer } from "../io/window/capture/tauri-screen";
import { createFootprintReader } from "../io/window/geometry/footprint";
import { screenWindow } from "../io/window/geometry/tauri-frame-window";
import { createDevtoolsWindowOpener } from "../io/window/openers/devtools-window";
import { createSettingsWindowOpener } from "../io/window/openers/settings-window";
import { excludeOwnOriginFromCorsFetch } from "../io/window/own-origin-fetch";
import { createLogger, initLogger } from "../logger";
import {
  createClickThroughSettings,
  localStorageClickThroughStorage,
} from "../settings/panels/click-through-settings";
import { presetIdForWindow } from "../settings/preset/active-preset";
import { readBoundPresetId } from "../settings/preset/bound-preset";
import { windowLabel } from "../settings/preset/pet-windows";
import { createUnifiedShown } from "../settings/unified/unified-shown";
import { createTurnNotice } from "../ui/chips/turn-notice";
import { createVoiceInputStatus } from "../ui/chips/voice-input-status";
import { screenBlockedNotice } from "../ui/notices/screen-blocked";
import { attachSummonKey } from "../ui/surfaces/summon-key";
import { wireMessageSurfaces } from "../ui/surfaces/wire";

const log = createLogger("bootstrap");

interface BootstrapHandle {
  dispose(): void;
}

async function bootstrap(): Promise<BootstrapHandle> {
  const boundId = readBoundPresetId();
  const bound = boundId !== null;
  const presetId = presetIdForWindow();
  excludeOwnOriginFromCorsFetch();
  await initLogger();
  const app = document.querySelector<HTMLDivElement>("#app");
  if (!app) {
    throw new Error("#app mount point not found");
  }

  // Disposer collection: every long-lived resource created below registers its own teardown
  // here at its creation site, instead of a separately hand-maintained list. Drained LIFO
  // (reverse of registration) — a single hot.dispose() registration for the whole module, so
  // a later resource can never silently displace an earlier one's teardown.
  const disposers = createDisposers();
  const { register, dispose: disposeWindow, isDisposed } = disposers;
  const role = createPetWindowRole({ boundId, disposeWindow, log });
  if (!role || isDisposed()) return { dispose: disposeWindow };
  const { dispose } = role;
  if (import.meta.env.DEV) {
    import.meta.hot?.dispose(dispose);
  }
  // A browser tab tears down on unload; the desktop app keeps its window state for the native close.
  if (!isTauri()) window.addEventListener("beforeunload", dispose, { once: true });
  register(wireCspViolationLog());

  // Root (positioning context) > stage (drag) + overlay (surfaces).
  // Stage = drag, overlay = pointer passthrough (input only exception).
  // Drag is handled via initDrag — gesture-stub seam allows per-region filtering.
  app.innerHTML = `
    <div class="yui-root">
      <div class="yui-stage"></div>
    </div>
  `;
  const root = app.querySelector<HTMLDivElement>(".yui-root")!;
  const stage = root.querySelector<HTMLDivElement>(".yui-stage")!;

  const { settingsStores, conversationStores, presetRegistry } = createWindowStores(register, role);
  const activeHours = createWindowActiveHours({
    activeHoursSettings: settingsStores.activeHoursSettings,
    basePaceSettings: settingsStores.basePaceSettings,
    agentSettings: settingsStores.agentSettings,
    proactiveGapSettings: settingsStores.proactiveGapSettings,
    restSettings: settingsStores.restSettings,
  });
  register(activeHours.dispose);
  const clickThroughSettings = createClickThroughSettings({
    storage: localStorageClickThroughStorage(
      boundId === null ? "main" : windowLabel("pet", boundId),
    ),
  });
  register(clickThroughSettings.dispose);
  register(
    applyTheme({
      store: settingsStores.themeSettings,
      root: document.documentElement,
      setNativeTheme: isTauri() ? (t) => getCurrentWindow().setTheme(t) : undefined,
    }),
  );
  register(
    applyTextScale({ store: settingsStores.textSizeSettings, root: document.documentElement }),
  );
  const petConfig = createPetConfig({ ...settingsStores, log });
  const config = petConfig.config;
  let stageRenderer: ReturnType<typeof createStageRenderer>;
  try {
    stageRenderer = createStageRenderer({
      stage,
      settings: settingsStores,
      register,
    });
  } catch (err) {
    if (isDisposed()) return { dispose };
    log.error("renderer_init_failed", { error: String(err) });
    showPetBootError({ root, err, register, cause: "graphics" });
    return { dispose };
  }
  const { renderer, ambient, lockWheelZoom } = stageRenderer;
  const footprint = createFootprintReader({
    renderer,
    contentOrigin: () =>
      screenWindow()
        .contentFrame()
        .then(({ x, y }) => ({ x, y })),
  });

  const voiceInputStatus = createVoiceInputStatus();
  register(() => voiceInputStatus.dispose());
  const turnNotice = createTurnNotice();
  register(turnNotice.dispose);
  const releaseNotice = createTurnNotice();
  register(releaseNotice.dispose);
  const allCommands = isTauri() ? createAllCommandsWire(presetId) : undefined;
  if (allCommands) register(allCommands.dispose);
  // Tool tells stay with the character in both window modes, so the status label backs the local surfaces.
  const statusLabel = wirePetStatusLabel({
    mount: root,
    settings: settingsStores,
    voice: voiceInputStatus,
    rest: activeHours,
    allCommands,
    clickThrough: clickThroughSettings,
    // Read when called; the settings opener is created further down the window entry.
    onOpenSettings: (page, focus) => openSettings(page, focus),
    notice: turnNotice,
    info: releaseNotice,
    register,
  });

  // Cross-window settings sync is wired before VRM/speaker selection so those stores can broadcast
  // through the returned callback; the reload half is wired after those selections exist.
  const {
    broadcastSettings,
    onRemoteChange,
    bridge: windowBridge,
    dispose: disposeCrossWindowSync,
  } = wireCrossWindowSync({
    bound,
    renderer,
    voiceInputStatus,
    stores: settingsStores,
    conversation: conversationStores,
    log,
  });
  register(() => disposeCrossWindowSync());
  // Written after the sync wiring, so the windows already open hear the first meeting.
  conversationStores.togetherStore.meet(Date.now());
  const unifiedShown = createUnifiedShown({
    switch: settingsStores.unifiedChatSwitch,
    onPetWindowsChanged: windowBridge.onPetWindowsChanged,
  });
  register(unifiedShown.dispose);
  const characterName = createCharacterName({
    registry: presetRegistry,
    boundId,
    agentSettings: settingsStores.agentSettings,
  });
  // Null until the configured bootstrap is built; its readers below fall back until then.
  let handles: ConfiguredBootstrapHandles | null = null;
  const { surfaces, local, remote, getMode, subscribeMode } = wireMessageSurfaces({
    boundId,
    settingsBridge: windowBridge,
    transcript: conversationStores.chatHistoryStore,
    characterName,
    mount: root,
    tool: statusLabel,
    bubbleDisplaySettings: settingsStores.bubbleDisplaySettings,
    // Her next line begins in the cloud look until the configured bootstrap builds her look.
    look: () => handles?.bubbleLook() ?? "cloud",
    // Replies show until the voice pipeline is configured (intended).
    voiceAvailable: () => handles?.voice.voiceAvailable() ?? false,
    leadingButton: THINGS_LEADING_BUTTON,
    messageWindowSettings: settingsStores.messageWindowSettings,
    shown: unifiedShown,
    footprint,
    register,
  });
  register(
    wirePlateName({ registry: presetRegistry, plate: local.plate, boundId, name: characterName }),
  );
  register(wirePlateShown({ plate: local.plate, petWindows: role.petWindows }));
  register(
    wireInputAnchor({
      renderer,
      stage,
      surfaces: local,
    }),
  );

  const screenCapturer = resolveScreenCapturer(() =>
    turnNotice.show(
      screenBlockedNotice(privacySettingsOpener("screen", { tauri: isTauri(), mac: isMacOS() })),
    ),
  );
  // Settings opens the current pet window's companion in Tauri or a browser popup.
  const openSettings = createSettingsWindowOpener(boundId, windowBridge.emitSettingsPage);
  const openDevtools = createDevtoolsWindowOpener();
  register(wireDevtoolsRequest({ bridge: windowBridge, boundId, open: openDevtools }));
  const { vrm, speaker } = wireAvatarSelection({
    renderer,
    getEndpoints: petConfig.getEndpoints,
    getTtsKey: () => config.secrets.get(TTS_API_KEY_SECRET),
    endpointsSettings: settingsStores.endpointsSettings,
    ttsKeySettings: settingsStores.ttsKeySettings,
    config,
    log,
    broadcastSettings,
    register,
    wantsPortrait: () => isTauri() && wantsPortrait(presetRegistry, presetId),
  });
  const { vrmSelection, loadVrmSerialized } = vrm;
  register(
    wirePortrait({
      presetId,
      registry: presetRegistry,
      onVrmLoaded: vrm.onVrmLoaded,
      store: storePortrait,
      log,
    }),
  );
  const { speakerSelection } = speaker;
  wireSettingsReload({
    onRemoteChange,
    vrmSelection,
    loadVrmSerialized,
    speakerSelection,
    log,
  });

  const webSocket = createWebSocketStores({
    getEndpoints: petConfig.getEndpoints,
    getChatKey: () => config.secrets.get(CHAT_API_KEY_SECRET),
    register,
  });
  publishWebSocketStores(webSocket, windowBridge, register);
  // A preset switch stops the turn and speech the way the stop button does, then reloads.
  register(
    wirePresetSwitch({
      registry: presetRegistry,
      boundId,
      bridge: windowBridge,
      onBeforeReload: webSocket.stopTurn,
    }),
  );

  // The bus and input source come first: the settings panel submits its help requests through them.
  // The bus is safe to create before config load: it only queues until the dispatcher starts popping.
  const candidates = createCandidateRecorder({
    append: appendRecord,
    presetId,
    now: Date.now,
  });
  const bus = createEventBus({
    onDrop: (env, reason) => {
      log.info("drop", { event_name: env.event_name, reason });
      // The other three reasons may carry an envelope that is not well-formed.
      if (reason === "capacity_overflow") candidates.end(env, "dropped", "bus_overflow");
      handles?.restoreSignals(env);
    },
  });
  const userInput = createUserInputSource(bus);
  register(wireFocusEnded({ bound, activeHours, bus }));
  const help = wireHelpGuide({ userInput, bridge: windowBridge, register });
  const sessionReset = createSessionResetAnnouncer(windowBridge.emitSessionReset, presetId);

  wirePetControls({
    stores: settingsStores,
    remoteSurfaces: remote,
    openSettings,
    register,
  });

  // ── Dispatcher spine ──────────────────────────────────────────────────────
  // event_bus → dispatcher → backend_caller → streamChat → backend → ControlEnvelope →
  // renderer.applyDirective. user.text_submitted drives this loop.

  // The launch Entrance's state, read by the summon key once the configured bootstrap builds it.
  register(
    attachSummonKey(surfaces, {
      isBlocked: () =>
        stage.classList.contains("is-entrance-hidden") || (handles?.isEntranceRunning() ?? false),
    }),
  );

  const { threads, terminal, threadsWindow, threadsAttach } = createMainThreads({
    bound,
    bridge: windowBridge,
    register,
    footprint,
  });
  openCharacterMenuWindow({
    bound,
    onError: (error) => log.error("character_menu_window_failed", { error: String(error) }),
  });

  // Config-driven load: configs/*.json → validated AppConfig. endpoints/motions etc
  // consumed during dispatcher·tts wiring. VRM displayed via avatar.vrm_url.
  let configuredDisposers: ReturnType<typeof createDisposers> | null = createDisposers();
  register(configuredDisposers.dispose);
  try {
    const cfg = await config.load();
    ambient.setConfig(cfg.avatar.liveliness);
    characterName.setPersona(cfg.persona);
    activeHours.setPersona(cfg.persona);
    if (isDisposed()) return { dispose };
    surfaces.setAttachmentLimits(cfg.guardrails.attachments);
    const configured = await createConfiguredBootstrap(cfg, {
      bound,
      threads,
      config,
      renderer,
      ambient,
      lockWheelZoom,
      surfaces,
      settings: settingsStores,
      activeHours,
      startAllCommands: allCommands?.start,
      clickThroughSettings,
      conversation: conversationStores,
      bus,
      candidates,
      userInput,
      voiceInputStatus,
      screenCapturer,
      vrm,
      speaker,
      root,
      stage,
      openSettings,
      turnNotice,
      statusLabel,
      footprint,
      onSessionReset: windowBridge.onSessionReset,
      onFirstConversationConnected: windowBridge.onFirstConversationConnected,
      onFirstConversationReplay: windowBridge.onFirstConversationReplay,
      emitCharacterAddressed: windowBridge.emitCharacterAddressed,
      onCharacterAddressed: windowBridge.onCharacterAddressed,
      unifiedShown,
      getMode,
      emitUserTurnDone: windowBridge.emitUserTurnDone,
      onUserTurnRouted: windowBridge.onUserTurnRouted,
      onSettingsStage: windowBridge.onSettingsStage,
      emitSettingsStageAsk: windowBridge.emitSettingsStageAsk,
      onRelationPreview: windowBridge.onRelationPreview,
      onMotionPreview: windowBridge.onMotionPreview,
      onFillerPreview: windowBridge.onFillerPreview,
      onFillerPreviewStop: windowBridge.onFillerPreviewStop,
      emitFillerPreviewEnded: windowBridge.emitFillerPreviewEnded,
      emitFillerPreviewReceived: windowBridge.emitFillerPreviewReceived,
      bridgeListening: windowBridge.listening,
      characterMenu: windowBridge,
      pushToTalkBridge: windowBridge,
      menuHost: {
        boundId,
        name: characterName.get,
        petWindows: role.petWindows,
        threadsWindow,
        emitThreadsOpenRequest: windowBridge.emitThreadsOpenRequest,
        announceSessionReset: sessionReset.announce,
      },
      onStopTurns: windowBridge.onStopTurns,
      emitVoiceSegment: windowBridge.emitVoiceSegment,
      emitSpeechOnset: windowBridge.emitSpeechOnset,
      threadsAttach,
      webSocketClient: webSocket.webSocketClient,
      delegations: webSocket.delegations,
      delegationHistory: webSocket.delegationHistory,
      reasoning: webSocket.reasoning,
      getEndpoints: petConfig.getEndpoints,
      getGuardrails: petConfig.getGuardrails,
      getPushToTalk: petConfig.getPushToTalk,
      isDisposed,
    });
    handles = configured;
    configuredDisposers.register(configured.dispose);
    if (isDisposed()) return { dispose };
    help.bindInteraction(configured.noteInteraction);
    sessionReset.bindGreeting(configured.greetLocal);
    webSocket.bind({
      vocabulary: configured.vocabulary.vocabulary,
      stopTurn: configured.stopTurn,
      windowTools: configured.windowTools,
    });
    // The Threads chip mounts after the signal chips and before the delegation chip.
    wirePetThreads({
      threads,
      terminal,
      threadsWindow,
      chipColumn: surfaces.chipColumn,
      chipFold: configured.chipFold,
      hold: configured.hold,
      availability: configured.availability,
      speechPlayback: configured.voice.speechPlayback,
      locomotion: configured.locomotion,
      threadTurn: configured.threadTurn,
      renderer,
      settings: settingsStores,
      config,
      register: configuredDisposers.register,
    });
    wirePetWebSocket({
      bound,
      socket: webSocket.webSocketClient,
      delegations: webSocket.delegations,
      chipColumn: surfaces.chipColumn,
      chipFold: configured.chipFold,
      getMode,
      subscribeMode,
      getEndpoints: petConfig.getEndpoints,
      settings: settingsStores,
      releaseNotice,
      openSettings,
      register: configuredDisposers.register,
    });
    wireChipColumn({
      root: surfaces.el,
      column: surfaces.chipColumn,
      statusLabelEl: statusLabel.el,
      dominantHand: settingsStores.dominantHandSettings,
      register: configuredDisposers.register,
    });
    if (import.meta.env.DEV) {
      try {
        await wireDevGlobals({
          renderer,
          ambient,
          surfaces,
          screenshotSettings: settingsStores.screenshotSettings,
          lipsyncSettings: settingsStores.lipsyncSettings,
          agentSettings: settingsStores.agentSettings,
          speechPlayback: configured.voice.speechPlayback,
          voiceInputStatus,
          userInput,
          bus,
          getDispatcher: () => configured.dispatcher,
          sitDown: () => configured.sitter.sitDown(null),
        });
      } catch (err) {
        log.error("dev_globals_failed", { error: String(err) });
      }
      if (isDisposed()) return { dispose };
    }
    configuredDisposers.register(
      wireConfigReload({
        config,
        renderer,
        surfaces,
        ambient,
        getGuardrails: petConfig.getGuardrails,
        getPushToTalk: petConfig.getPushToTalk,
        configured,
        vrm,
        log,
      }),
    );
    const configWatch = wireConfigWatch({
      config,
      log,
      register: configuredDisposers.register,
    });
    // DEV-only: polling watcher runs — edits to configs/*.json reflected immediately.
    if (import.meta.env.DEV) {
      try {
        configWatch.startDev();
      } catch (err) {
        log.error("config_watch_failed", { error: String(err) });
      }
    }
    log.info("bootstrap_ready");
  } catch (err) {
    handles = null;
    if (configuredDisposers) {
      const child = configuredDisposers;
      configuredDisposers = null;
      try {
        child.dispose();
      } catch (cleanupErr) {
        log.error("configured_cleanup_failed", { error: String(cleanupErr) });
      }
    }
    if (isDisposed()) return { dispose };
    log.error("config_or_vrm_load_failed", { error: String(err) });
    // The boot error card names the cause, ConfigError or VRM.
    showPetBootError({
      root,
      err,
      register,
      onDismiss: () => statusLabel.dispose(),
    });
  }
  return { dispose };
}

void bootstrap();
