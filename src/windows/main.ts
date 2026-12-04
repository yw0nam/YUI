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
import { createWindowActiveHours } from "../app/active-hours/window-active-hours";
import { wireFocusEnded } from "../app/active-hours/wire-focus-ended";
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
import { wireThreadsChip } from "../app/threads-chip/wire-threads-chip";
import { wireThreadsOpenRequests } from "../app/threads-chip/wire-threads-open-requests";
import { wireThreadReactions } from "../app/threads-reaction/wire-thread-reactions";
import {
  createDelegationChipMount,
  messageWindowSuppression,
} from "../app/turn/push/delegation-chip-mount";
import { createPushStores, publishPushStores } from "../app/turn/push/push-stores";
import { wirePushMode } from "../app/turn/push/wire-push";
import { createSessionResetAnnouncer } from "../app/turn/session-reset-announcer";
import { CHAT_API_KEY_SECRET, TTS_API_KEY_SECRET } from "../config/secrets";
import { type BusEnvelope, createEventBus } from "../dispatcher/core/event-bus";
import { createUserInputSource } from "../dispatcher/sources/user-input-source";
import { createTerminalClient } from "../io/terminal/terminal-client";
import { onTerminalOpen } from "../io/terminal/terminal-open-event";
import { createThreadsClient } from "../io/threads/threads-client";
import { micSettingsOpener } from "../io/voice/open-mic-settings";
import { screenSettingsOpener } from "../io/window/capture/open-screen-settings";
import { resolveScreenCapturer } from "../io/window/capture/tauri-screen";
import { listenCurrentWindowBlur } from "../io/window/current-window";
import { createCharacterMenuWindow } from "../io/window/openers/character-menu-window";
import { createDevtoolsWindowOpener } from "../io/window/openers/devtools-window";
import { createSettingsWindowOpener } from "../io/window/openers/settings-window";
import { createThreadsWindowController } from "../io/window/openers/threads-window";
import { excludeOwnOriginFromCorsFetch } from "../io/window/own-origin-fetch";
import { createLogger, initLogger } from "../logger";
import { presetIdForWindow } from "../settings/preset/active-preset";
import { readBoundPresetId } from "../settings/preset/bound-preset";
import { userCloseness } from "../settings/relations/user-closeness";
import { createUnifiedShown } from "../settings/unified/unified-shown";
import { createStatusLabel } from "../ui/chips/status-label";
import { createTurnNotice } from "../ui/chips/turn-notice";
import { createVoiceInputStatus } from "../ui/chips/voice-input-status";
import { showBootError } from "../ui/notices/boot-error";
import { screenBlockedNotice } from "../ui/notices/screen-blocked";
import { attachChipColumn } from "../ui/surfaces/chip-column";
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
    pacerGapSettings: settingsStores.pacerGapSettings,
    restSettings: settingsStores.restSettings,
  });
  register(activeHours.dispose);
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
    boundId,
    register,
  });

  const voiceInputStatus = createVoiceInputStatus();
  register(() => voiceInputStatus.dispose());
  const turnNotice = createTurnNotice();
  register(turnNotice.dispose);
  // Tool tells stay with the character in both window modes, so the status label backs the local surfaces.
  const statusLabel = createStatusLabel({
    mount: root,
    settings: settingsStores.screenshotSettings,
    screenSettings: settingsStores.screenSettings,
    voice: voiceInputStatus,
    rest: activeHours,
    onOpenSettings: (page) => openSettings(page),
    onOpenMicSettings: micSettingsOpener({ tauri: isTauri(), mac: isMacOS() }),
    notice: turnNotice,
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
  const { surfaces, local, remote, getMode, subscribeMode } = wireMessageSurfaces({
    boundId,
    settingsBridge: windowBridge,
    transcript: conversationStores.chatHistoryStore,
    characterName,
    mount: root,
    tool: statusLabel,
    bubblePersistSettings: settingsStores.bubblePersistSettings,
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
      screenBlockedNotice(screenSettingsOpener({ tauri: isTauri(), mac: isMacOS() })),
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

  const push = createPushStores({
    getEndpoints: petConfig.getEndpoints,
    getChatKey: () => config.secrets.get(CHAT_API_KEY_SECRET),
    register,
  });
  publishPushStores(push, windowBridge, register);
  // A preset switch stops the turn and speech the way the stop button does, then reloads.
  register(
    wirePresetSwitch({
      registry: presetRegistry,
      boundId,
      bridge: windowBridge,
      onBeforeReload: push.stopTurn,
    }),
  );

  // The bus and input source come first: the settings panel submits its help requests through them.
  // The bus is safe to create before config load: it only queues until the dispatcher starts popping.
  let restoreSignals: ((env: BusEnvelope) => void) | null = null;
  const bus = createEventBus({
    onDrop: (env, reason) => {
      log.info("drop", { event_name: env.event_name, reason });
      restoreSignals?.(env);
    },
  });
  const userInput = createUserInputSource(bus);
  if (!bound) register(wireFocusEnded({ activeHours, bus }));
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

  register(attachSummonKey(surfaces));

  // Threads belong to the main character: one client feeds the chip, the two tools and the waiting line.
  const threads = bound ? null : createThreadsClient();
  if (threads) register(() => threads.dispose());
  // Access requests wait on the main chip beside the Threads.
  const terminal = bound ? null : createTerminalClient();
  if (terminal) register(() => terminal.dispose());
  // The chip, the tray's Terminal item and every bound window's Character menu open one Threads window.
  const threadsWindow = bound ? null : createThreadsWindowController({ bridge: windowBridge });
  if (threadsWindow) register(() => threadsWindow.dispose());
  // Every pet window's Character menu draws in the one menu window main creates.
  if (!bound)
    void createCharacterMenuWindow().catch((error) =>
      log.error("character_menu_window_failed", { error: String(error) }),
    );
  register(
    wireThreadsOpenRequests({
      onTerminalOpen,
      onThreadsOpenRequest: windowBridge.onThreadsOpenRequest,
      threadsWindow,
    }),
  );

  // Config-driven load: configs/*.json → validated AppConfig. endpoints/motions etc
  // consumed during dispatcher·tts wiring. VRM displayed via avatar.vrm_url.
  try {
    const cfg = await config.load();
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
      conversation: conversationStores,
      bus,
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
      bridgeListening: windowBridge.listening,
      characterMenu: windowBridge,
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
      threadsAttach: bound ? undefined : windowBridge,
      pushSocket: push.pushSocket,
      delegations: push.delegations,
      delegationHistory: push.delegationHistory,
      reasoning: push.reasoning,
      getEndpoints: petConfig.getEndpoints,
      getGuardrails: petConfig.getGuardrails,
      isDisposed,
    });
    restoreSignals = configured.restoreSignals;
    register(configured.dispose);
    if (isDisposed()) return { dispose };
    help.bindInteraction(configured.noteInteraction);
    sessionReset.bindGreeting(configured.greetLocal);
    push.bind({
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
      isDndOn: () => activeHours.dnd.get().enabled,
    });
    register(threadsChip.dispose);
    register(
      wireThreadReactions({
        threads,
        threadsWindow,
        slotRect: threadsChip.slotRect,
        chipTaps: threadsChip.onTap,
        dispatcher: configured.dispatcher,
        speechPlayback: configured.voice.speechPlayback,
        locomotion: configured.locomotion,
        renderer,
        settings: settingsStores,
        dnd: activeHours.dnd,
        config,
        threadTurn: configured.threadTurn,
      }),
    );
    register(
      wirePushMode({
        socket: push.pushSocket,
        chip: createDelegationChipMount({
          mount: surfaces.chipColumn,
          collapsed: configured.chipFold,
          store: push.delegations,
          pushState: push.pushSocket,
          onOpenSettings: () => openSettings("conn"),
          suppression: messageWindowSuppression({ getMode, subscribe: subscribeMode }),
        }),
        getEndpoints: petConfig.getEndpoints,
        endpointsSettings: settingsStores.endpointsSettings,
        chatKeySettings: settingsStores.chatKeySettings,
      }),
    );
    register(
      attachChipColumn(surfaces.el, {
        statusLabel: statusLabel.el,
        onWindowBlur: listenCurrentWindowBlur,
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
        idleMotionSettings: settingsStores.idleMotionSettings,
        getCloseness: () =>
          userCloseness({
            relations: conversationStores.relationsStore,
            relationsSwitch: settingsStores.relationsSwitch,
          }),
        getGuardrails: petConfig.getGuardrails,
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
