/** Stores, config, cross-window sync, and the settings panel remounted on locale change, bound to the query's preset when it names one, and editing the preset `?edit=` names. */
import { CHAT_API_KEY_SECRET, STT_API_KEY_SECRET } from "../../config/secrets";
import {
  createLocalAccessSection,
  createPresetNameResolver,
  createSettingsLocalAccessClient,
} from "../../features/local-access/settings-window";
import { createQuickControls, createSettingsStage } from "../../features/quick-controls";
import { importVrmFromFile, removeUserVrm } from "../../io/assets/vrm-import";
import { createDelegationHistory } from "../../io/bridge/delegations/delegation-history";
import { createMirroredDelegations } from "../../io/bridge/delegations/delegations-bridge";
import { createSettingsBridge } from "../../io/bridge/settings-bridge";
import { selectFetch } from "../../io/chat/stream/chat-client";
import { createMcpHost, mcpHostManage } from "../../io/mcp-host/mcp-host";
import { createSttServerCheck } from "../../io/voice/stt-server-check";
import { resolveScreenSourceProvider } from "../../io/window/capture/tauri-screen";
import { subscribeFileDrop } from "../../io/window/file-drop/file-drop";
import { sendStageSpot } from "../../io/window/geometry/stage-spot";
import {
  closeSettingsWindow,
  titleSettingsWindow,
  wireStorageSync,
} from "../../io/window/openers/settings-window";
import { createLogger } from "../../logger";
import { createActiveMood } from "../../settings/mood/active-mood";
import { createMoodStore, localStorageMood } from "../../settings/mood/mood-store";
import type { PageRequest } from "../../settings/panels/settings-pages";
import { presetIdForWindow } from "../../settings/preset/active-preset";
import { readBoundPresetId } from "../../settings/preset/bound-preset";
import type { PresetRegistry } from "../../settings/preset/preset-registry";
import { createUnifiedShown } from "../../settings/unified/unified-shown";
import { isTauri } from "../../tauri-env";
import { createVoiceInputStatus } from "../../ui/chips/voice-input-status";
import { subscribe as subscribeLocale, t } from "../../ui/i18n";
import { createImportGate } from "../card-io/import-gate";
import { wireCardIo } from "../card-io/wire-card-io";
import type { Disposers } from "../disposers";
import { wirePetWindowsSync } from "../pet-windows/wire-pet-windows-sync";
import { quickControlsConfigDefaults } from "../settings/config-defaults";
import { wireCueLocaleSync } from "../settings/wire-cue-locale-sync";
import { wirePresetSwitch } from "../settings/wire-preset";
import { wireWindowSettings } from "../settings/wire-window-settings";
import { editTargetUrl } from "./edit-target-url";
import { opensOnConnection, takeRequestedPage, wireSettingsPage } from "./wire-settings-page";
import { wireVoiceMirror } from "./wire-voice-mirror";

const log = createLogger("settings-bootstrap");

/** Wires the settings window into `app`: stores, cross-window sync, and the re-mounting quick controls. */
export async function wireSettingsWindow(deps: {
  app: HTMLElement;
  lifecycle: Disposers;
  presetRegistry: PresetRegistry;
  createQuickControls?: typeof createQuickControls;
  wireWindowSettings?: typeof wireWindowSettings;
}): Promise<void> {
  const { app } = deps;
  const makeQuickControls = deps.createQuickControls ?? createQuickControls;
  const initWindowSettings = deps.wireWindowSettings ?? wireWindowSettings;
  const { register, dispose } = deps.lifecycle;
  const boundId = readBoundPresetId();
  const requested = takeRequestedPage();
  const reloadOnCharacter = (id: string, request?: PageRequest): void =>
    location.replace(
      editTargetUrl(location.href, id, boundId ?? deps.presetRegistry.get().active, request),
    );
  // Listens from the start: an opener may ask for a page while this window still boots.
  const bridge = createSettingsBridge(undefined, { windowKind: "settings" });
  const settingsPage = wireSettingsPage({
    bridge,
    boundId,
    editing: presetIdForWindow,
    active: () => deps.presetRegistry.get().active,
    retarget: reloadOnCharacter,
  });
  register(settingsPage.dispose);

  const shared = await initWindowSettings({
    bridge,
    register,
    isDisposed: deps.lifecycle.isDisposed,
    presetRegistry: deps.presetRegistry,
    log,
  });
  if (!shared) return;
  const {
    settingsStores,
    conversationStores,
    presetRegistry,
    petWindows,
    config,
    vrmSelection,
    swapVrm,
    pushSocket,
    sessionReset,
  } = shared;
  const {
    speakerSelection,
    swapSpeaker,
    refreshSpeaker,
    pickVoiceImport,
    dropVoiceImport,
    commitVoiceImport,
    registerCopiedVoice,
    removeVoice,
    refreshVoiceList,
    canManageVoices,
    canReuploadVoices,
    canPasteVoiceId,
    checkTtsServer,
  } = shared.speaker;
  const {
    screenshotSettings,
    idleThrottleSettings,
    proactiveSettings,
    scheduleSettings,
    workflowSettings,
    agentNotifySettings,
    threadTurnsSettings,
    threadReactionsSettings,
    threadReactionThresholdsSettings,
    presenceSettings,
    proactiveGapSettings,
    screenSettings,
    screenKnobSettings,
    guardrailsSettings,
    lipsyncSettings,
    vadSettings,
    fillerSettings,
    ttsParamsSettings,
    activeHoursSettings,
    basePaceSettings,
    readingsSettings,
    ttsSettings,
    agentSettings,
    userNameSettings,
    themeSettings,
    textSizeSettings,
    endpointsSettings,
    sttServerSettings,
    chatKeySettings,
    sttKeySettings,
    ttsKeySettings,
    cameraSettings,
    gazeSettings,
    climbSettings,
    fallSettings,
    bubblePersistSettings,
    oneVoiceSettings,
    messageWindowSettings,
    idleMotionSettings,
    expressMotionSettings,
    relationsSwitch,
    moodSwitch,
    unifiedChatSwitch,
  } = settingsStores;
  // Quick Controls' session reset and History tab read the same instances the sync reloads.
  const { sessionStore, sessionDiagnostics, chatHistoryStore, signalHistoryStore } =
    conversationStores;
  const voiceInputStatus = createVoiceInputStatus();
  const sourceProvider = resolveScreenSourceProvider();

  // BYO-VRM import (settings window) — no renderer, delegate load/metadata to pet window. Copy file,
  // add option with filename stem label, select only. Pet window performs actual load cross-window.
  // Cancel (null) silently ignored.
  const importVrm = async (): Promise<void> => {
    const option = await importVrmFromFile(vrmSelection);
    if (option === null) return;
    vrmSelection.addUserOption(option);
    vrmSelection.select(option.id);
  };

  const unifiedShown = createUnifiedShown({
    switch: unifiedChatSwitch,
    onPetWindowsChanged: bridge.onPetWindowsChanged,
  });
  register(unifiedShown.dispose);
  // The delegations list rides the same bridge; this window mirrors it, never a second socket.
  const delegations = createMirroredDelegations({ bridge });
  // The pet window writes the history to storage before it emits the live list, so each emit is the cue to re-read it.
  const delegationHistory = createDelegationHistory();
  const unsubscribeDelegationHistory = delegations.subscribe(() =>
    delegationHistory.reloadFromStorage(),
  );
  // The foot names the window's own character, which differs from the edited preset while `?edit=` is set.
  const stagePresetId = boundId ?? presetRegistry.get().active;
  const stageMoodStore =
    stagePresetId === presetIdForWindow()
      ? conversationStores.moodStore
      : createMoodStore({ storage: localStorageMood({ presetId: stagePresetId }) });
  const reloadStageMood =
    stageMoodStore === conversationStores.moodStore
      ? () => {}
      : () => stageMoodStore.reloadFromStorage();
  const stageMood = createActiveMood({
    store: stageMoodStore,
    enabled: () => moodSwitch.get().enabled,
    subscribeEnabled: moodSwitch.subscribe,
  });

  const onWindowFocus = (): void => {
    delegations.refresh();
    delegationHistory.reloadFromStorage();
    reloadStageMood();
    quickControls.windowFocused();
  };
  window.addEventListener("focus", onWindowFocus);

  // One host across the panel's re-mounts; outside Tauri there is no host and no Plugins page.
  const mcpHost = isTauri() ? createMcpHost() : undefined;
  if (mcpHost) register(mcpHost.dispose);

  const cardImportGate = createImportGate();

  // Read once: a locale change rebuilds the panel, and the page stays until the window closes.
  const openOnConnection = opensOnConnection(shared.getEndpoints());
  const localAccess = createSettingsLocalAccessClient();
  register(localAccess.dispose);
  const localAccessSection = createLocalAccessSection({
    client: localAccess,
    presetName: createPresetNameResolver({
      getPresets: presetRegistry.get,
      getPersona: quickControlsConfigDefaults(config).getPersona,
    }),
  });

  // The window is a row: the stage, then the panel's host.
  const stage = createSettingsStage({
    mount: app,
    presetRegistry,
    petWindows,
    boundId,
    agentSettings,
    getPersona: quickControlsConfigDefaults(config).getPersona,
    onSettingsChanged: bridge.onSettingsChanged,
    mood: stageMood,
  });
  const panelHost = app.appendChild(document.createElement("div"));
  panelHost.className = "yui-settings-panel";

  const buildQuickControls = (): ReturnType<typeof createQuickControls> => {
    titleSettingsWindow(t("settings.title"));
    return makeQuickControls({
      mount: panelHost,
      pushSocket,
      announceSessionReset: sessionReset.announce,
      delegations: {
        get: delegationHistory.get,
        subscribe: delegationHistory.subscribe,
        refresh: delegationHistory.reloadFromStorage,
      },
      // Escape closes the settings window.
      onCloseWindow: closeSettingsWindow,
      agentSettings,
      userNameSettings,
      themeSettings,
      textSizeSettings,
      settings: screenshotSettings,
      idleThrottleSettings,
      gazeSettings,
      climbSettings,
      fallSettings,
      proactiveSettings,
      scheduleSettings,
      workflowSettings,
      agentNotifySettings,
      threadTurnsSettings,
      threadReactionsSettings,
      threadReactionThresholdsSettings,
      presenceSettings,
      proactiveGapSettings,
      rateLimitSettings: guardrailsSettings,
      screenSettings,
      screenKnobSettings,
      sourceProvider,
      voiceStatus: voiceInputStatus,
      lipsync: lipsyncSettings,
      vad: vadSettings,
      fillerSettings,
      ttsParamsSettings,
      activeHoursSettings,
      basePaceSettings,
      readingsSettings,
      ttsSettings,
      vrmSelection,
      swapVrm,
      importVrm,
      removeUserVrm,
      speakerSelection,
      swapSpeaker,
      refreshSpeaker,
      pickVoiceImport,
      dropVoiceImport,
      commitVoiceImport,
      removeVoice,
      refreshVoiceList,
      canManageVoices,
      canReuploadVoices,
      canPasteVoiceId,
      ...wireCardIo({
        registry: presetRegistry,
        vrmSelection,
        speakerSelection,
        removeVoice,
        registerCopiedVoice,
        gate: cardImportGate,
      }),
      ...(isTauri() ? { subscribeFileDrop } : {}),
      // Renderer in main window, pass gain preview via bridge → main window VRM mouth moves.
      onGainPreview: (mouthOpen) => bridge.emitMouthPreview(mouthOpen),
      onGainPreviewEnd: () => bridge.emitMouthPreview(null),
      // The user row's drag preview: this preset's pet window stages each attitude crossing.
      onRelationPreview: bridge.emitRelationPreview,
      // The pet window owns the input source: the request travels there and is submitted.
      onGuide: (guide, text) => bridge.emitHelpGuide({ guide, text }),
      getChatApiKey: () => config.secrets.get(CHAT_API_KEY_SECRET),
      getFetch: selectFetch,
      checkSttServer: createSttServerCheck({
        getEndpoints: shared.getEndpoints,
        getApiKey: () => config.secrets.get(STT_API_KEY_SECRET),
      }),
      checkTtsServer,
      getEndpoints: shared.getEndpoints,
      onResetViewpoint: () => cameraSettings.resetOrbit(),
      endpointsSettings,
      sttServerSettings,
      chatKeySettings,
      sttKeySettings,
      ttsKeySettings,
      ...quickControlsConfigDefaults(config),
      idleMotionSettings,
      expressMotionSettings,
      plugins: mcpHost && { host: mcpHost, manage: mcpHostManage },
      sessionDiagnostics,
      sessionStore,
      transcript: chatHistoryStore,
      signalHistory: signalHistoryStore,
      bubblePersistSettings,
      oneVoiceSettings,
      messageWindowSettings,
      presetRegistry,
      petWindows,
      relationsStore: conversationStores.relationsStore,
      relationsSwitch,
      moodSwitch,
      unifiedChatSwitch,
      unifiedShown,
      boundId,
      onEditTarget: (id) => reloadOnCharacter(id),
      showVoiceInput: boundId === null,
      openOnConnection,
      onFirstConversationConnected: bridge.emitFirstConversationConnected,
      onReplayFirstConversation: bridge.emitFirstConversationReplay,
      onOpenDevtools: bridge.emitOpenDevtools,
      localAccessSection,
      clearLocalAccess: () => localAccess.clearPreset(presetIdForWindow()),
    });
  };

  // quick-controls fully re-mounts on display language change (setLocale → i18n.subscribe).
  // Defer to microtask so component doesn't destroy itself during its own click handler.
  let quickControls = buildQuickControls();
  // The panel opens on creation; open() is idempotent and lands on the requested page.
  quickControls.open(requested ?? undefined);
  settingsPage.attach((request) => quickControls.open(request));

  const unsubscribeCueSync = wireCueLocaleSync(settingsStores);
  const unsubscribeLocale = subscribeLocale(() => {
    queueMicrotask(() => {
      if (deps.lifecycle.isDisposed()) return;
      const tab = quickControls.selectedTab();
      quickControls.dispose();
      quickControls = buildQuickControls();
      quickControls.open({ page: tab });
    });
  });

  const disposeVoiceMirror =
    boundId === null ? wireVoiceMirror({ voiceInputStatus, bridge }).dispose : () => {};

  // The pet window stops the turn on the same switch; this window only follows it.
  const disposePresetSwitch = wirePresetSwitch({ registry: presetRegistry, bridge, boundId });

  // Drains LIFO, so registered in reverse of the teardown order.
  register(wirePetWindowsSync({ petWindows, bridge }));
  register(disposePresetSwitch);
  register(() => voiceInputStatus.dispose());
  register(() => window.removeEventListener("focus", onWindowFocus));
  register(disposeVoiceMirror);
  register(() => delegationHistory.dispose());
  register(unsubscribeDelegationHistory);
  register(() => delegations.dispose());
  register(unsubscribeLocale);
  if (stageMoodStore !== conversationStores.moodStore) {
    register(() => stageMoodStore.dispose());
    register(wireStorageSync([stageMoodStore]));
    register(bridge.onSettingsChanged(reloadStageMood));
  }
  register(stage.dispose);
  register(
    sendStageSpot({
      emit: bridge.emitSettingsStage,
      onAsk: bridge.onSettingsStageAsk,
      preset: boundId,
      stage: stage.el,
    }),
  );
  register(unsubscribeCueSync);
  // Runs first: disposing the controls commits dirty endpoint/key fields, which must still
  // reach the broadcast path and a live bridge.
  register(() => quickControls.dispose());
  window.addEventListener("beforeunload", dispose);
}
