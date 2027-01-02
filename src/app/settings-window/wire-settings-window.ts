/** Stores, config, cross-window sync, and the settings panel remounted on locale change, bound to the query's preset when it names one, and editing the preset `?edit=` names. */
import { invoke } from "@tauri-apps/api/core";
import { CHAT_API_KEY_SECRET, STT_API_KEY_SECRET } from "../../config/secrets";
import {
  createLocalAccessSection,
  createPresetNameResolver,
  createSettingsLocalAccessClient,
} from "../../features/local-access/settings-window";
import {
  createMirroredRefusedShortcut,
  createPushToTalkRow,
} from "../../features/push-to-talk/settings-window";
import {
  createQuickControls,
  createSettingsStage,
  listOpenApps,
} from "../../features/quick-controls/settings-window";
import {
  createLoginItem,
  createStartAtLoginRow,
} from "../../features/start-at-login/settings-window";
import { createStepAsideClient } from "../../features/step-aside";
import { createSettingsMotionsSection } from "../../features/user-motions/settings-window";
import { createActivityClient } from "../../io/activity/activity-client";
import { importVrmFromFile, removeUserVrm } from "../../io/assets/vrm-import";
import { importVrmaFiles, removeUserVrma } from "../../io/assets/vrma-import";
import { createDelegationHistory } from "../../io/bridge/delegations/delegation-history";
import { createMirroredDelegations } from "../../io/bridge/delegations/delegations-bridge";
import { createSettingsBridge } from "../../io/bridge/settings-bridge";
import { selectFetch } from "../../io/http/select-fetch";
import { createMcpHost, mcpHostManage } from "../../io/mcp-host/mcp-host";
import { createSttServerCheck } from "../../io/voice/stt-server-check";
import { privacySettingsOpener } from "../../io/window/capture/open-screen-settings";
import { resolveScreenSourceProvider } from "../../io/window/capture/tauri-screen";
import { subscribeFileDrop } from "../../io/window/file-drop/file-drop";
import { sendStageSpot } from "../../io/window/geometry/stage-spot";
import {
  closeSettingsWindow,
  titleSettingsWindow,
  wireStorageSync,
} from "../../io/window/openers/settings-window";
import { createWindowMovePermission } from "../../io/window/window-move-permission";
import { createLogger } from "../../logger";
import { createStageMood } from "../../settings/mood/stage-mood";
import type { PageRequest } from "../../settings/panels/settings-tabs";
import { presetIdForWindow } from "../../settings/preset/active-preset";
import { readBoundPresetId } from "../../settings/preset/bound-preset";
import type { PresetRegistry } from "../../settings/preset/preset-registry";
import { createUnifiedShown } from "../../settings/unified/unified-shown";
import { createVoiceOutput } from "../../settings/voice/output/voice-output";
import { mergePushToTalk } from "../../settings/voice/push-to-talk-settings";
import { currentOs, isMacOS, isTauri, isWindows } from "../../tauri-env";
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

const log = createLogger("wire-settings-window");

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
    webSocketClient,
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
    stepAsidePresentationsSettings,
    playfulReactionsSettings,
    windowPushOtherAppsSettings,
    mouthTapeSettings,
    excludedAppsSettings,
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
    toolPanelsSettings,
    reactionMarksSettings,
    dominantHandSettings,
    climbSettings,
    fallSettings,
    entranceSettings,
    bubbleDisplaySettings,
    oneVoiceSettings,
    messageWindowSettings,
    userMotions,
    motionSettings,
    relationsSwitch,
    moodSwitch,
    unifiedChatSwitch,
    pushToTalkSettings,
    noticingSettings,
    noticingTimingSettings,
    decisionKeySettings,
    decisionHealthSettings,
    speakingReasonsSettings,
  } = settingsStores;
  // Quick Controls' session reset and General tab read the same instances the sync reloads.
  const { sessionDiagnostics, chatHistoryStore, signalHistoryStore } = conversationStores;
  const voiceInputStatus = createVoiceInputStatus();
  const voiceOutput = createVoiceOutput(settingsStores);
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
  const stageMood = createStageMood({
    footPresetId: boundId ?? presetRegistry.get().active,
    windowPresetId: presetIdForWindow(),
    windowStore: conversationStores.moodStore,
    moodSwitch,
  });

  const refusedShortcut =
    boundId === null && isTauri() ? createMirroredRefusedShortcut({ bridge }) : undefined;
  if (refusedShortcut) register(refusedShortcut.dispose);

  const onWindowFocus = (): void => {
    delegations.refresh();
    delegationHistory.reloadFromStorage();
    stageMood.reload();
    refusedShortcut?.refresh();
  };
  window.addEventListener("focus", onWindowFocus);

  // One host across the panel's re-mounts; outside Tauri there is no host and no Plugins group.
  const mcpHost = isTauri() ? createMcpHost() : undefined;
  if (mcpHost) register(mcpHost.dispose);

  // One object across the panel's re-mounts.
  const openScreenSettings = privacySettingsOpener("screen", { tauri: isTauri(), mac: isMacOS() });
  const noticing = {
    settings: noticingSettings,
    keys: decisionKeySettings,
    health: decisionHealthSettings,
    timing: noticingTimingSettings,
    reasons: speakingReasonsSettings,
    activity: createActivityClient(),
    getFetch: selectFetch,
    openScreenSettings,
  };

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
  const stepAside = createStepAsideClient();
  register(stepAside.dispose);
  const motionsSection =
    userMotions && motionSettings
      ? createSettingsMotionsSection({
          config,
          userMotions,
          motionSettings,
          agentSettings,
          presetRegistry,
          petWindows,
          editedPresetId: presetIdForWindow(),
          importVrmaFiles,
          removeUserVrma,
          onPreview: bridge.emitMotionPreview,
          stepAside,
        })
      : undefined;
  const pushToTalkRow = refusedShortcut
    ? createPushToTalkRow({
        store: pushToTalkSettings,
        getEffective: () =>
          mergePushToTalk(
            quickControlsConfigDefaults(config).getPushToTalkDefault(),
            pushToTalkSettings.get(),
          ),
        refused: refusedShortcut,
        getEndpoints: shared.getEndpoints,
        subscribeSttServer: sttServerSettings.subscribe,
        os: currentOs(),
        log,
      })
    : undefined;
  const startAtLoginRow = isTauri()
    ? createStartAtLoginRow({ loginItem: createLoginItem(), os: currentOs() })
    : undefined;
  const windowMovePermission = createWindowMovePermission();

  // The window is a row: the stage, then the panel's host.
  const stage = createSettingsStage({
    mount: app,
    presetRegistry,
    petWindows,
    boundId,
    agentSettings,
    getPersona: quickControlsConfigDefaults(config).getPersona,
    onSettingsChanged: bridge.onSettingsChanged,
    mood: stageMood.reader,
  });
  const panelHost = app.appendChild(document.createElement("div"));
  panelHost.className = "yui-settings-panel";

  const buildQuickControls = (): ReturnType<typeof createQuickControls> => {
    titleSettingsWindow(t("settings.title"));
    return makeQuickControls({
      mount: panelHost,
      webSocketClient,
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
      stepAsidePresentationsSettings,
      playfulReactionsSettings,
      windowPushOtherAppsSettings,
      windowMovePermission,
      mouthTapeSettings,
      excludedAppsSettings,
      listOpenApps: () => listOpenApps({ isTauri, invoke }),
      openScreenSettings,
      windows: isTauri() && isWindows(),
      gazeSettings,
      toolPanelsSettings,
      reactionMarksSettings,
      dominantHandSettings,
      climbSettings,
      fallSettings,
      entranceSettings,
      proactiveSettings,
      scheduleSettings,
      workflowSettings,
      agentNotifySettings,
      threadTurnsSettings,
      threadReactionsSettings,
      threadReactionThresholdsSettings,
      noticing,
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
      fillerTry: {
        send: bridge.emitFillerPreview,
        stop: bridge.emitFillerPreviewStop,
        onReceived: bridge.onFillerPreviewReceived,
        onEnded: bridge.onFillerPreviewEnded,
      },
      ttsParamsSettings,
      activeHoursSettings,
      basePaceSettings,
      readingsSettings,
      voiceOutput,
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
      plugins: mcpHost && { host: mcpHost, manage: mcpHostManage },
      sessionDiagnostics,
      transcript: chatHistoryStore,
      signalHistory: signalHistoryStore,
      bubbleDisplaySettings,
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
      motionsSection,
      pushToTalkRow,
      startAtLoginRow,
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
  register(stageMood.dispose);
  register(wireStorageSync([{ reloadFromStorage: stageMood.reload }]));
  register(bridge.onSettingsChanged(stageMood.reload));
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
