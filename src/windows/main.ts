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
import { createConfiguredBootstrap } from "../app/bootstrap-configured";
import { wireDevtoolsRequest } from "../app/controls/wire-devtools-request";
import { wireHelpGuide } from "../app/controls/wire-help-guide";
import { wirePetControls } from "../app/controls/wire-pet-controls";
import { wireCrossWindowSync } from "../app/cross-window/wire-cross-window";
import { wireSettingsReload } from "../app/cross-window/wire-window-sync";
import { wireCspViolationLog } from "../app/csp-violation";
import { wireDevGlobals } from "../app/dev/wire-dev-globals";
import { createDisposers } from "../app/disposers";
import { createCharacterName } from "../app/message/character-name";
import { wirePlateName } from "../app/message/wire-plate-name";
import { createPetWindowRole } from "../app/pet-windows/pet-window-role";
import { createWindowStores } from "../app/settings/window-stores";
import { wireAvatarSelection } from "../app/settings/wire-avatar";
import { createPetConfig, wireConfigReload, wireConfigWatch } from "../app/settings/wire-config";
import { wirePresetSwitch } from "../app/settings/wire-preset";
import { createStageRenderer } from "../app/stage/stage-renderer";
import { wireInputAnchor } from "../app/stage/wire-pet-stage";
import { createSessionResetAnnouncer } from "../app/turn/session-reset-announcer";
import {
  createDelegationChipMount,
  messageWindowSuppression,
} from "../app/turn/websocket/delegation-chip-mount";
import {
  createWebSocketStores,
  publishWebSocketStores,
} from "../app/turn/websocket/websocket-stores";
import { wireReleaseNotice } from "../app/turn/websocket/wire-release-notice";
import { wireWebSocketMode } from "../app/turn/websocket/wire-websocket";
import { CHAT_API_KEY_SECRET, TTS_API_KEY_SECRET } from "../config/secrets";
import { createCandidateRecorder } from "../dispatcher/backend/candidate-recorder";
import { type BusEnvelope, createEventBus } from "../dispatcher/core/event-bus";
import { createUserInputSource } from "../dispatcher/sources/user-input-source";
import { createWindowActiveHours, wireFocusEnded } from "../features/active-hours";
import { openCharacterMenuWindow } from "../features/character-menu";
import { createAllCommandsWire } from "../features/local-access";
import { createMainThreads, wireThreadReactions, wireThreadsChip } from "../features/threads";
import { appendRecord } from "../io/chat/record/turn-record-log";
import { micSettingsOpener } from "../io/voice/open-mic-settings";
import { privacySettingsOpener } from "../io/window/capture/open-screen-settings";
import { resolveScreenCapturer } from "../io/window/capture/tauri-screen";
import { listenCurrentWindowBlur } from "../io/window/current-window";
import { createDevtoolsWindowOpener } from "../io/window/openers/devtools-window";
import { createSettingsWindowOpener } from "../io/window/openers/settings-window";
import { excludeOwnOriginFromCorsFetch } from "../io/window/own-origin-fetch";
import { createLogger, initLogger } from "../logger";
import { chatPresetOf } from "../settings/backend/chat-provider-presets";
import {
  createClickThroughSettings,
  localStorageClickThroughStorage,
} from "../settings/panels/click-through-settings";
import { presetIdForWindow } from "../settings/preset/active-preset";
import { readBoundPresetId } from "../settings/preset/bound-preset";
import { windowLabel } from "../settings/preset/pet-windows";
import { createUnifiedShown } from "../settings/unified/unified-shown";
import { createStatusLabel } from "../ui/chips/status-label";
import { createTurnNotice } from "../ui/chips/turn-notice";
import { createVoiceInputStatus } from "../ui/chips/voice-input-status";
import type { BubbleLook } from "../ui/message/speech-bubble";
import { showBootError } from "../ui/notices/boot-error";
import { screenBlockedNotice } from "../ui/notices/screen-blocked";
import { attachChipColumn } from "../ui/surfaces/chip-column";
import { wireChipColumnSide } from "../ui/surfaces/chip-column-side";
import { attachSummonKey } from "../ui/surfaces/summon-key";
import { wireMessageSurfaces } from "../ui/surfaces/wire";

const log = createLogger("bootstrap");

interface BootstrapHandle {
  dispose(): void;
}

async function bootstrap(): Promise<BootstrapHandle> {
  const boundId = readBoundPresetId();
  const bound = boundId !== null;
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
  const { renderer, ambient, lockWheelZoom } = createStageRenderer({
    stage,
    settings: settingsStores,
    register,
  });

  const voiceInputStatus = createVoiceInputStatus();
  register(() => voiceInputStatus.dispose());
  const turnNotice = createTurnNotice();
  register(turnNotice.dispose);
  const releaseNotice = createTurnNotice();
  register(releaseNotice.dispose);
  const allCommands = isTauri() ? createAllCommandsWire(presetIdForWindow()) : undefined;
  if (allCommands) register(allCommands.dispose);
  // Tool tells stay with the character in both window modes, so the status label backs the local surfaces.
  const statusLabel = createStatusLabel({
    mount: root,
    settings: settingsStores.screenshotSettings,
    screenSettings: settingsStores.screenSettings,
    voice: voiceInputStatus,
    rest: activeHours,
    onEndRest: () => settingsStores.restSettings.end(),
    onToggleVoice: () => voiceInputStatus.set("idle"),
    allCommands,
    clickThrough: clickThroughSettings,
    onOpenSettings: (page) => openSettings(page),
    onOpenMicSettings: micSettingsOpener({ tauri: isTauri(), mac: isMacOS() }),
    notice: turnNotice,
    info: releaseNotice,
  });
  register(() => statusLabel.dispose());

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
  // Replies show until the voice pipeline is configured (intended).
  let readVoiceAvailable: () => boolean = () => false;
  // Her next line begins in the cloud look until the configured bootstrap builds her look.
  let readBubbleLook: () => BubbleLook = () => "cloud";
  // The launch Entrance's state, read by the summon key once the configured bootstrap builds it.
  let isEntranceRunning: () => boolean = () => false;
  const { surfaces, local, remote, getMode, subscribeMode } = wireMessageSurfaces({
    boundId,
    settingsBridge: windowBridge,
    transcript: conversationStores.chatHistoryStore,
    characterName,
    mount: root,
    tool: statusLabel,
    bubbleDisplaySettings: settingsStores.bubbleDisplaySettings,
    look: () => readBubbleLook(),
    voiceAvailable: () => readVoiceAvailable(),
    messageWindowSettings: settingsStores.messageWindowSettings,
    shown: unifiedShown,
    register,
  });
  register(
    wirePlateName({ registry: presetRegistry, plate: local.plate, boundId, name: characterName }),
  );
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
  });
  const { vrmSelection, loadVrmSerialized } = vrm;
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
  let restoreSignals: ((env: BusEnvelope) => void) | null = null;
  const candidates = createCandidateRecorder({
    append: appendRecord,
    presetId: presetIdForWindow(),
    now: Date.now,
  });
  const bus = createEventBus({
    onDrop: (env, reason) => {
      log.info("drop", { event_name: env.event_name, reason });
      // The other three reasons may carry an envelope that is not well-formed.
      if (reason === "capacity_overflow") candidates.end(env, "dropped", "bus_overflow");
      restoreSignals?.(env);
    },
  });
  const userInput = createUserInputSource(bus);
  register(wireFocusEnded({ bound, activeHours, bus }));
  const help = wireHelpGuide({ userInput, bridge: windowBridge, register });
  const sessionReset = createSessionResetAnnouncer(
    windowBridge.emitSessionReset,
    presetIdForWindow(),
  );

  wirePetControls({
    stores: settingsStores,
    remoteSurfaces: remote,
    openSettings,
    register,
  });

  // ── Dispatcher spine ──────────────────────────────────────────────────────
  // event_bus → dispatcher → backend_caller → streamChat → backend → ControlEnvelope →
  // renderer.applyDirective. user.text_submitted drives this loop.

  register(
    attachSummonKey(surfaces, {
      isBlocked: () => stage.classList.contains("is-entrance-hidden") || isEntranceRunning(),
    }),
  );

  const { threads, terminal, threadsWindow, threadsAttach } = createMainThreads({
    bound,
    bridge: windowBridge,
    register,
  });
  openCharacterMenuWindow({
    bound,
    onError: (error) => log.error("character_menu_window_failed", { error: String(error) }),
  });

  // Config-driven load: configs/*.json → validated AppConfig. endpoints/motions etc
  // consumed during dispatcher·tts wiring. VRM displayed via avatar.vrm_url.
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
      onSessionReset: windowBridge.onSessionReset,
      onFirstConversationConnected: windowBridge.onFirstConversationConnected,
      onFirstConversationReplay: windowBridge.onFirstConversationReplay,
      emitCharacterAddressed: windowBridge.emitCharacterAddressed,
      onCharacterAddressed: windowBridge.onCharacterAddressed,
      unifiedShown,
      emitUserTurnDone: windowBridge.emitUserTurnDone,
      onUserTurnRouted: windowBridge.onUserTurnRouted,
      onSettingsStage: windowBridge.onSettingsStage,
      emitSettingsStageAsk: windowBridge.emitSettingsStageAsk,
      onRelationPreview: windowBridge.onRelationPreview,
      onMotionPreview: windowBridge.onMotionPreview,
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
    restoreSignals = configured.restoreSignals;
    readVoiceAvailable = configured.voice.voiceAvailable;
    readBubbleLook = configured.bubbleLook;
    isEntranceRunning = configured.isEntranceRunning;
    register(configured.dispose);
    if (isDisposed()) return { dispose };
    help.bindInteraction(configured.noteInteraction);
    sessionReset.bindGreeting(configured.greetLocal);
    webSocket.bind({
      vocabulary: configured.vocabulary.vocabulary,
      stopTurn: configured.stopTurn,
      windowTools: configured.windowTools,
    });
    // After the signal chips, before the delegation chip.
    const threadsChip = wireThreadsChip({
      client: threads,
      terminal,
      threadsWindow,
      mount: surfaces.chipColumn,
      collapsed: configured.chipFold,
      isDndOn: () => configured.hold.held(),
    });
    register(threadsChip.dispose);
    register(
      wireThreadReactions({
        threads,
        threadsWindow,
        slotRect: threadsChip.slotRect,
        chipTaps: threadsChip.onTap,
        availability: configured.availability,
        speechPlayback: configured.voice.speechPlayback,
        locomotion: configured.locomotion,
        renderer,
        settings: settingsStores,
        hold: configured.hold,
        config,
        threadTurn: configured.threadTurn,
      }),
    );
    register(
      wireWebSocketMode({
        socket: webSocket.webSocketClient,
        chip: createDelegationChipMount({
          mount: surfaces.chipColumn,
          collapsed: configured.chipFold,
          store: webSocket.delegations,
          webSocketState: webSocket.webSocketClient,
          onOpenSettings: () => openSettings("conn"),
          suppression: messageWindowSuppression({ getMode, subscribe: subscribeMode }),
        }),
        getEndpoints: petConfig.getEndpoints,
        endpointsSettings: settingsStores.endpointsSettings,
        chatKeySettings: settingsStores.chatKeySettings,
      }),
    );
    if (!bound) {
      register(
        wireReleaseNotice({
          socket: webSocket.webSocketClient,
          appVersion: () => __APP_VERSION__,
          presetName: (baseUrl) => chatPresetOf("websocket", baseUrl)?.name,
          notice: releaseNotice,
          openConnection: () => openSettings("conn"),
        }),
      );
    }
    register(
      attachChipColumn(surfaces.el, {
        statusLabel: statusLabel.el,
        onWindowBlur: listenCurrentWindowBlur,
      }),
    );
    register(
      wireChipColumnSide({
        column: surfaces.chipColumn,
        hand: settingsStores.dominantHandSettings,
      }),
    );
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
        configured.dispose();
        throw err;
      }
      if (isDisposed()) return { dispose };
    }
    register(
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
    const configWatch = wireConfigWatch({ config, log, register });
    // DEV-only: polling watcher runs — edits to configs/*.json reflected immediately.
    if (import.meta.env.DEV) {
      configWatch.startDev();
    }
    log.info("bootstrap_ready");
  } catch (err) {
    if (isDisposed()) return { dispose };
    log.error("config_or_vrm_load_failed", { error: String(err) });
    // The boot error card names the cause, ConfigError or VRM.
    if (!isDisposed()) showBootError(root, err, register);
  }
  return { dispose };
}

void bootstrap();
