/** Settings panel: six tabs over their mounted panels beside the stage, wired to the window lifecycle. */

import { createElement, createRef, type ReactNode } from "react";
import type { ActiveHoursSettingsStore } from "../../../settings/active-hours/active-hours-settings";
import type { BasePaceSettingsStore } from "../../../settings/active-hours/base-pace-settings";
import type { BubbleDisplaySettingsStore } from "../../../settings/appearance/bubble-display-settings";
import type { createTextSizeSettings } from "../../../settings/appearance/text-size-settings";
import type { createThemeSettings } from "../../../settings/appearance/theme-settings";
import type { ThreadReactionThresholdsSettingsStore } from "../../../settings/threads/thread-reaction-thresholds-settings";
import type { ThreadTurnsSettingsStore } from "../../../settings/threads/thread-turns-settings";
import "./settings-window.css";
import "../../../ui/controls/row/row.css";
import "./quick-controls.css";
import "./tabs/tabs.css";
import "../../../ui/controls/controls.css";
import type { AvatarOption } from "../../../config/validators/avatar/types";
import type { FillerConfig } from "../../../config/validators/filler";
import type { PersonaConfig } from "../../../config/validators/persona/types";
import { type EndpointsConfig, type GuideKey, isWebSocketApi } from "../../../contract";
import type { RelationPreview } from "../../../contract/types";
import type { createVrmSelection } from "../../../io/assets/vrm-selection";
import type { createChatHistoryStore } from "../../../io/chat/conversation/chat-history-store";
import type { createSessionDiagnosticsStore } from "../../../io/chat/conversation/session-diagnostics";
import type { createSignalHistoryStore } from "../../../io/chat/conversation/signal-history-store";
import type { DelegationItem } from "../../../io/chat/websocket/websocket-frames";
import type { ServerCheck } from "../../../io/http/server-check";
import type { McpHost, McpHostManage } from "../../../io/mcp-host/mcp-host";
import type {
  createSpeakerSelection,
  SpeakerOption,
} from "../../../io/voice/voices/speaker-selection";
import type {
  PickedVoiceImport,
  VoiceImportDetails,
} from "../../../io/voice/voices/voice-import-flow";
import type { ScreenSourceProvider } from "../../../io/window/capture/screen-source-provider";
import type { SubscribeFileDrop } from "../../../io/window/file-drop/file-drop";
import type { WindowMovePermission } from "../../../io/window/window-move-permission";
import { createLogger } from "../../../logger";
import type { DominantHandSettingsStore } from "../../../settings/avatar/dominant-hand-settings";
import type { createLipsyncSettings } from "../../../settings/avatar/lipsync-settings";
import type { createAgentNotifySettings } from "../../../settings/backend/agent-notify-settings";
import type { createAgentSettings } from "../../../settings/backend/agent-settings";
import type {
  ApiKeySettingsStore,
  ChatKeySettingsStore,
} from "../../../settings/backend/api-key-settings";
import {
  type createEndpointsSettings,
  type EndpointOverrides,
  effectiveChatApi,
} from "../../../settings/backend/endpoints-settings";
import type {
  GuardrailsSettingsStore,
  RateLimitDefaults,
} from "../../../settings/backend/guardrails-settings";
import type {
  createSttServerSettings,
  SttServerOverrides,
} from "../../../settings/backend/stt-server-settings";
import type { createWorkflowSettings } from "../../../settings/backend/workflow-settings";
import type {
  ScreenKnobSettingsStore,
  ScreenOverrides,
} from "../../../settings/capture/screen-settings";
import type { createScreenshotSettings } from "../../../settings/capture/screenshot-settings";
import type { createProactiveSettings } from "../../../settings/cues/proactive-settings";
import type { createScheduleSettings } from "../../../settings/cues/schedule-settings";
import type { createUserNameSettings } from "../../../settings/identity/user-name-settings";
import type { MessageWindowSettingsStore } from "../../../settings/panels/message-window-settings";
import type {
  PageRequest,
  SettingsFocus,
  SettingsTab,
} from "../../../settings/panels/settings-tabs";
import type { ClampedIntSettingsStore, FlagSettingsStore } from "../../../settings/persisted-store";
import type { ExcludedAppsSettings } from "../../../settings/playful/excluded-apps-settings";
import { presetIdForWindow } from "../../../settings/preset/active-preset";
import type { PetWindows } from "../../../settings/preset/pet-windows";
import type { PresetRegistry } from "../../../settings/preset/preset-registry";
import type { RelationsStore } from "../../../settings/relations/relations-store";
import type { UnifiedShown } from "../../../settings/unified/unified-shown";
import type { createFillerSettings } from "../../../settings/voice/filler-settings";
import type { VoiceOutput } from "../../../settings/voice/output/voice-output";
import type { createReadingsSettings } from "../../../settings/voice/readings-settings";
import type { TtsParamsSettingsStore } from "../../../settings/voice/tts-params/tts-params-settings";
import type { createVadSettings } from "../../../settings/voice/vad-settings";
import type { VoiceInputStatus } from "../../../ui/chips/voice-input-status";
import type { TabsHandle } from "../../../ui/controls/tabs";
import type { TooltipHostHandle } from "../../../ui/controls/tooltip";
import { t } from "../../../ui/i18n";
import { mountReactRoot } from "../../../ui/react-root/mount-react-root";
import type { WebSocketClientPanelPort } from "./connection/websocket-client-port";
import { initialTabOf } from "./constants";
import { createDelegationFeed } from "./delegations/delegation-feed";
import { createPanelShell } from "./panel-shell";
import { type CardIoPorts, hasImportNotice } from "./persona/card/card-io";
import { createEditedPreset } from "./preset/edited-preset";
import type { NoticingDeps } from "./proactive/noticing/noticing-deps";
import {
  DECISION_KEY_TARGET,
  NOTICING_PICTURE_TARGET,
  NOTICING_TARGET,
} from "./proactive/noticing/noticing-focus";
import { bindTransportLinks } from "./sections/websocket-reason/websocket-reason";
import { SettingsPanel, type SettingsSearchHandle } from "./settings-panel";
import { createCharacterTab } from "./tabs/character/character-tab";
import { createConnectionTab } from "./tabs/connection/connection-tab";
import { createGeneralTab } from "./tabs/general/general-tab";
import { createMovementTab } from "./tabs/movement/movement-tab";
import { openAndFocus } from "./tabs/open-and-focus";
import { closeAdvanced } from "./tabs/tab-advanced";
import type { TabContext, TabController } from "./tabs/tab-controller";
import { eachTab } from "./tabs/tab-controller";
import { createTalkTab } from "./tabs/talk/talk-tab";
import { createVoiceTab } from "./tabs/voice/voice-tab";
import type { FillerTryPort } from "./voice/filler/filler-try";

type ScreenshotSettingsStore = ReturnType<typeof createScreenshotSettings>;
type AgentNotifySettingsStore = ReturnType<typeof createAgentNotifySettings>;
type ProactiveSettingsStore = ReturnType<typeof createProactiveSettings>;
type ScheduleSettingsStore = ReturnType<typeof createScheduleSettings>;
type WorkflowSettingsStore = ReturnType<typeof createWorkflowSettings>;
type LipsyncSettingsStore = ReturnType<typeof createLipsyncSettings>;
type VadSettingsStore = ReturnType<typeof createVadSettings>;
type ThemeSettingsStore = ReturnType<typeof createThemeSettings>;
type TextSizeSettingsStore = ReturnType<typeof createTextSizeSettings>;
type UserNameSettingsStore = ReturnType<typeof createUserNameSettings>;
type AgentSettingsStore = ReturnType<typeof createAgentSettings>;
type EndpointsSettingsStore = ReturnType<typeof createEndpointsSettings>;
type SttServerSettingsStore = ReturnType<typeof createSttServerSettings>;
type FillerSettingsStore = ReturnType<typeof createFillerSettings>;
type ReadingsSettingsStore = ReturnType<typeof createReadingsSettings>;
type VrmSelectionStore = ReturnType<typeof createVrmSelection>;
type SpeakerSelectionStore = ReturnType<typeof createSpeakerSelection>;
type SessionDiagnosticsStore = ReturnType<typeof createSessionDiagnosticsStore>;
type ChatHistoryStore = ReturnType<typeof createChatHistoryStore>;
type SignalHistoryStore = ReturnType<typeof createSignalHistoryStore>;

/** The delegations list as the settings window sees it — mirrored over the bridge. */
export interface DelegationsPanelPort {
  get(): DelegationItem[];
  subscribe(cb: (items: DelegationItem[]) => void): () => void;
  /** Ask the owner again — a mirror's only way to re-filter past its TTL without a new frame. */
  refresh?(): void;
}

export interface QuickControlsOptions {
  mount: HTMLElement;
  settings: ScreenshotSettingsStore;
  /** Idle power-save (30fps cap) on/off store. When off, always full frame. */
  idleThrottleSettings: FlagSettingsStore;
  /** Step aside in presentations on/off store, Windows only. */
  stepAsidePresentationsSettings: FlagSettingsStore;
  /** Device-wide Let her act up switch (menu resistance and control reactions). */
  playfulReactionsSettings: FlagSettingsStore;
  /** Device-wide switch: her idle push may move other apps' windows. */
  windowPushOtherAppsSettings: FlagSettingsStore;
  /** macOS Accessibility permission for pushing other apps' windows; absent reads not_needed. */
  windowMovePermission?: WindowMovePermission;
  /** Device-wide Mouth tape switch. */
  mouthTapeSettings: FlagSettingsStore;
  /** Device-wide excluded apps where playful reactions pause while frontmost. */
  excludedAppsSettings: ExcludedAppsSettings;
  /** Lists currently open app names for the excluded-apps quick picks; absent lists none. */
  listOpenApps?: () => Promise<readonly string[]>;
  /** Opens the macOS Screen Recording pane; absent where there is none. */
  openScreenSettings?: () => void;
  /** The presentation signal exists on Windows only. */
  windows: boolean;
  /** Proactive speech on/off + cue list store. */
  proactiveSettings: ProactiveSettingsStore;
  /** Time-based schedule cue on/off + cue list store. */
  scheduleSettings: ScheduleSettingsStore;
  /** Saved webhook workflows fired from the Talk tab. */
  workflowSettings: WorkflowSettingsStore;
  sourceProvider: ScreenSourceProvider;
  voiceStatus: VoiceInputStatus;
  lipsync: LipsyncSettingsStore;
  /** STT silence threshold (ms) single-value store. The Voice tab slider drives it. */
  vad: VadSettingsStore;
  agentSettings: AgentSettingsStore;
  vrmSelection: VrmSelectionStore;
  /** Perform actual swap + commit store on success. Component doesn't call store.select directly. */
  swapVrm: (option: AvatarOption) => Promise<void>;
  /** Full import flow: file select → load → addUserOption + select. Inline error on reject. */
  importVrm: () => Promise<void>;
  /** Delete imported VRM's app-data file (idempotent). Called separately from store removal. */
  removeUserVrm: (id: string) => Promise<void>;
  speakerSelection: SpeakerSelectionStore;
  /** Perform actual speaker swap + commit store on success. Component doesn't call store.select directly. */
  swapSpeaker: (option: SpeakerOption) => Promise<void>;
  /** Re-register speaker's reference voice (PUT /voices). Server-side update only — doesn't change speaker selection/store. */
  refreshSpeaker: (option: SpeakerOption) => Promise<void>;
  /** Import pick step: stages the copy in Rust, returns its staging id + a naming-row seed (null on cancel). */
  pickVoiceImport: () => Promise<PickedVoiceImport | null>;
  /** Import drop step: stages the file dropped onto the window. */
  dropVoiceImport: () => Promise<PickedVoiceImport | null>;
  /** Import commit step: uploads the staged copy under the typed name → addUserOption + select. Inline error on reject. */
  commitVoiceImport: (
    stagedId: string,
    name: string,
    details?: VoiceImportDetails,
  ) => Promise<void>;
  /** Delete imported voice's app-data file (idempotent). Called separately from store removal. */
  removeVoice: (id: string) => Promise<void>;
  /** Whether the TTS provider takes imported voices — gates import, delete and re-upload. */
  canManageVoices: () => boolean;
  /** Whether the TTS provider takes a clip again under the voice's own id — gates re-upload. */
  canReuploadVoices: () => boolean;
  /** On shows the speaker list's paste-id field. */
  canPasteVoiceId: () => boolean;
  /** Refetches the TTS server's voice list on panel open (the server may come up after the app). Fire-and-forget. */
  refreshVoiceList?: () => void;
  onGainPreview: (mouthOpen: number) => void;
  onGainPreviewEnd: () => void;
  /** Reset the camera viewpoint (orbit angles) to head-on. Renders the section when set. */
  onResetViewpoint?: () => void;
  onOpenDevtools?: () => void;
  /** Asks the character to explain from a bundled guide. Renders the Help section when set. */
  onGuide?: (guide: GuideKey, text: string) => void;
  /** Escape closes the OS window through it (host injected). Without it, Escape is a no-op. */
  onCloseWindow?: () => void;
  /** The bundled default cards and `{{user}}` fallback words (undefined if not loaded). */
  getPersona?: () => PersonaConfig | undefined;
  /** Device-wide "Your name" store for the General tab. */
  userNameSettings: UserNameSettingsStore;
  /** Device-wide theme store for the General tab's Appearance row. */
  themeSettings: ThemeSettingsStore;
  /** Device-wide text size store for the General tab's Text size row. */
  textSizeSettings: TextSizeSettingsStore;
  /** User-edited endpoint overrides store. Empty value = fallback. */
  endpointsSettings: EndpointsSettingsStore;
  /** The STT server (address, model, language), one setting for every character. */
  sttServerSettings: SttServerSettingsStore;
  /** chat API key overrides store. Empty value = use build-time key. Value is secret — no logging. */
  chatKeySettings: ChatKeySettingsStore;
  /** STT API key overrides store. Same pattern as chat key. Value is secret — no logging. */
  sttKeySettings: ApiKeySettingsStore;
  /** TTS (openai-compatible) API key overrides store. Value is secret — no logging. */
  ttsKeySettings: ApiKeySettingsStore;
  /** Default bundled-config endpoints to show as placeholder (undefined if not loaded). */
  getEndpointDefaults?: () => EndpointOverrides | undefined;
  /** The bundled STT server shown as placeholders (undefined if not loaded). */
  getSttServerDefaults?: () => SttServerOverrides | undefined;
  /** Default bundled-config value for Chat API dropdown when no override (undefined if not loaded). */
  getDefaultChatApi?: () => string | undefined;
  /** The Fish voice per app language, for the Voice server's voice step (undefined if not loaded). */
  getDefaultVoices?: () => NonNullable<EndpointsConfig["tts_default_voices"]> | undefined;
  /** Resolves the chat key the chat turn would send, per request (SecretProvider path). */
  getChatApiKey?: () => Promise<string | undefined>;
  /** Environment fetch for the model list read (selectFetch()), undefined → globalThis.fetch. */
  getFetch?: () => Promise<typeof globalThis.fetch | undefined>;
  /** Asks the STT server whether it answers, for the Voice tab's STT line; undefined hides the line. */
  checkSttServer?: () => Promise<ServerCheck | null>;
  /** Asks the TTS server whether it answers, for the Voice tab's TTS line; undefined hides the line. */
  checkTtsServer?: () => Promise<ServerCheck | null>;
  /** The window's effective endpoints, backing the STT and TTS lines and the Voice tab's chat check. */
  getEndpoints?: () => EndpointsConfig | null;
  /** WebSocket transport — the chat section shows its state, and "Start fresh" resets the conversation on it. */
  webSocketClient?: WebSocketClientPanelPort;
  /** "Start fresh" calls it after the transcript boundary is written. */
  announceSessionReset?: () => void;
  /** Delegated-work list for the session section. The pet window publishes it. */
  delegations?: DelegationsPanelPort;
  /** Session diagnostics (context usage · last compression), read by the occupancy readout. */
  sessionDiagnostics?: SessionDiagnosticsStore;
  /** Unified conversation transcript. Feeds the General tab; "Start fresh" closes the running session in it. */
  transcript?: Pick<ChatHistoryStore, "startNewSession" | "current" | "subscribe">;
  /** Signal records. Feed the General tab beside the turns they ran in. */
  signalHistory?: Pick<SignalHistoryStore, "current" | "subscribe">;
  /** Thinking filler settings store. Gates the filler section and the card export's filler pools. */
  fillerSettings: FillerSettingsStore;
  /** Bundled filler config for shipped phrases and emotions (undefined if not loaded). */
  getFillerConfig?: () => FillerConfig | undefined;
  /** Sends filler Try and Stop to her pet window and listens for its answer. */
  fillerTry?: FillerTryPort;
  /** Each character's TTS parameter values, edited in the Voice tuning section. */
  ttsParamsSettings: TtsParamsSettingsStore;
  /** Per-character active hours store. With it, the Talk first tab renders the Active hours editor. */
  activeHoursSettings?: ActiveHoursSettingsStore;
  /** Device-wide base pace store. With it, the Talk first tab renders How often she speaks up. */
  basePaceSettings?: BasePaceSettingsStore;
  /** Pronunciation list store. */
  readingsSettings: ReadingsSettingsStore;
  /** Whether her voice is on. If absent, that toggle row won't render. */
  voiceOutput?: VoiceOutput;
  /** One-voice-at-a-time store. If absent, that toggle row won't render. */
  oneVoiceSettings?: FlagSettingsStore;
  /** Cursor gaze (eye contact) on/off store. If absent, that toggle row won't render. */
  gazeSettings?: FlagSettingsStore;
  /** Tool panels on/off store. If absent, that toggle row won't render. */
  toolPanelsSettings?: FlagSettingsStore;
  /** Reaction marks on/off store. If absent, that toggle row won't render. */
  reactionMarksSettings?: FlagSettingsStore;
  /** The hand she works tool panels with. If absent, the Character tab's dominant hand row won't render. */
  dominantHandSettings?: DominantHandSettingsStore;
  /** Ambient window-climbing on/off store. If absent, that toggle row won't render. */
  climbSettings?: FlagSettingsStore;
  /** Falling on/off store. If absent, that toggle row won't render. */
  fallSettings?: FlagSettingsStore;
  /** Launch entrance on/off store. If absent, that toggle row won't render. */
  entranceSettings?: FlagSettingsStore;
  /** Agent notification on/off store. If absent, that toggle row won't render. */
  agentNotifySettings?: AgentNotifySettingsStore;
  /** Thread turns level store. With agentNotifySettings, renders the Thread turns row under Threads. */
  threadTurnsSettings?: ThreadTurnsSettingsStore;
  /** Thread reactions on/off store. If absent, that toggle row won't render. */
  threadReactionsSettings?: FlagSettingsStore;
  /** Reaction thresholds store. With threadReactionsSettings, renders the Reaction thresholds rows under Threads. */
  threadReactionThresholdsSettings?: ThreadReactionThresholdsSettingsStore;
  /** What she remembers and why she speaks up. If absent, those Talk first rows won't render. */
  noticing?: NoticingDeps;
  /** Bubble display mode store. If absent, the radio group won't render. */
  bubbleDisplaySettings?: BubbleDisplaySettingsStore;
  /** Docked/popped message-window mode store. If absent, that toggle row won't render. */
  messageWindowSettings?: MessageWindowSettingsStore;
  /** Away detection store. If absent, the presence row in the Talk tab won't render. */
  presenceSettings?: ClampedIntSettingsStore;
  /** Global proactive gap store. If absent, that row in the Talk tab won't render. */
  proactiveGapSettings?: ClampedIntSettingsStore;
  /** Guardrail rate-limit overrides. If absent, the cap rows in the Talk tab won't render. */
  rateLimitSettings?: GuardrailsSettingsStore;
  /** Bundled config caps shown when a field carries no override (undefined if not loaded). */
  getRateLimitDefaults?: () => RateLimitDefaults | undefined;
  /** Screen-watch on/off store. If absent, the screen-watch section won't render. */
  screenSettings?: FlagSettingsStore;
  /** Screen-watch threshold overrides. If absent, the knob group won't be editable. */
  screenKnobSettings?: ScreenKnobSettingsStore;
  /** Bundled config thresholds shown when a knob carries no override (undefined if not loaded). */
  getScreenDefaults?: () => ScreenOverrides | undefined;
  /** The MCP host and its managing commands. If absent, the Plugins group won't render. */
  plugins?: { host: McpHost; manage: McpHostManage };
  /** Card file steps, wired by the app layer. */
  importPreset: CardIoPorts["importPreset"];
  importDroppedPreset: CardIoPorts["importDroppedPreset"];
  importBusy: CardIoPorts["importBusy"];
  exportPresetFile: CardIoPorts["exportPresetFile"];
  exportCardPng: CardIoPorts["exportCardPng"];
  inspectPresetVrm: CardIoPorts["inspectPresetVrm"];
  removeCardThumbnail: CardIoPorts["removeCardThumbnail"];
  /** Opens the photo picker for a preset and returns its new thumbnail URL; absent outside Tauri. */
  pickPresetPhoto?: CardIoPorts["pickPresetPhoto"];
  /** This window's file drag events; absent outside Tauri, and then no drop cover. */
  subscribeFileDrop?: SubscribeFileDrop;
  /** Preset list and active preset. If absent, the preset header and the tab scope lines won't render. */
  presetRegistry?: PresetRegistry;
  petWindows?: PetWindows;
  /** This window's preset's relations, shown under the preset row. */
  relationsStore?: RelationsStore;
  /** The Relations switch: the Relations section's toggle and the relation line's gate. */
  relationsSwitch: FlagSettingsStore;
  /** The Mood switch: the Character tab's Mood and relations row gating Mood across every character. */
  moodSwitch?: FlagSettingsStore;
  /** The user row's attitude crossings, `{from, to}`, reach this preset's pet window. */
  onRelationPreview: (preview: RelationPreview) => void;
  /** The Unified chat switch: the Character tab's Group chat row; absent where the window cannot be opened. */
  unifiedChatSwitch?: FlagSettingsStore;
  /** Whether the unified chat window shows; the message window row is locked off meanwhile. */
  unifiedShown?: UnifiedShown;
  boundId?: string | null;
  /** The preset header picks the preset the window edits. */
  onEditTarget: (id: string) => void;
  showVoiceInput?: boolean;
  /** Chat was unconfigured at window open: the panel opens on Connection. */
  openOnConnection?: boolean;
  /** The Connection tab connected. */
  onFirstConversationConnected?: () => void;
  /** General's Replay button: the pet window replays the first conversation. */
  onReplayFirstConversation?: () => void;
  /** Optional Local files and commands section rendered below Screen capture on the Connection tab. */
  localAccessSection?: () => ReactNode;
  /** Optional Motions section rendered under VRM on the Character tab. */
  motionsSection?: () => ReactNode;
  /** Optional Push to talk row rendered under Voice input on the Voice tab. */
  pushToTalkRow?: (goToSttUrl: () => void) => ReactNode;
  /** Optional Start at login row rendered on the General tab. */
  startAtLoginRow?: () => ReactNode;
  /** Clears the edited preset's folder access on Start fresh. */
  clearLocalAccess?: () => Promise<void> | void;
}

interface QuickControls {
  el: HTMLElement;
  /** Shows the panel. The request's page lands instead of the one last left selected, and its focus focuses that field there. */
  open(request?: PageRequest): void;
  /** The tab the panel shows now. */
  selectedTab(): SettingsTab;
  dispose(): void;
}

export function createQuickControls(options: QuickControlsOptions): QuickControls {
  const {
    mount,
    textSizeSettings,
    presetRegistry,
    petWindows,
    boundId,
    onEditTarget,
    agentSettings,
    getPersona,
    onCloseWindow,
    refreshVoiceList,
    openOnConnection = false,
  } = options;
  const log = createLogger("quick-controls");

  const el = document.createElement("div");
  el.className = "yui-quick";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", t("panel.dialog_label"));
  const syncTextScale = (): void => {
    el.dataset.textScale = String(textSizeSettings.current().scale);
  };
  syncTextScale();
  const stopTextScale = textSizeSettings.subscribe(syncTextScale);

  // Attached before the panel renders: Base UI registers a slider's thumb only while it is connected.
  mount.appendChild(el);

  const tabs = createRef<TabsHandle>();
  const tooltip = createRef<TooltipHostHandle>();
  const dropHost = createRef<HTMLDivElement>();
  const search = createRef<SettingsSearchHandle>();

  // Effective chat protocol: the user's override, else the bundled default.
  function isWebSocketMode(): boolean {
    return isWebSocketApi(
      effectiveChatApi(options.endpointsSettings.get().chat_api, options.getDefaultChatApi?.()),
    );
  }

  const delegationFeed = createDelegationFeed(options.delegations);
  const selectTab = (tab: SettingsTab): void => {
    tabs.current?.select(tab);
  };
  const ctx: TabContext = {
    options,
    selectTab,
    log,
    isVoiceTabSelected: () => tabs.current?.selected() === "voice",
    isWebSocketMode,
    delegationFeed,
    dropHost,
  };
  const controllers: Record<SettingsTab, TabController> = {
    talk: createTalkTab(ctx),
    voice: createVoiceTab(ctx),
    character: createCharacterTab(ctx),
    movement: createMovementTab(ctx),
    connection: createConnectionTab(ctx),
    general: createGeneralTab(ctx),
  };

  // An import reloads the window; what it could not bring is said on the Character tab.
  const initialTab: SettingsTab = hasImportNotice() ? "character" : initialTabOf(openOnConnection);
  let activeTab: SettingsTab = initialTab;

  // ── The panel's one root: preset strip · six tabs · every tab's panel · the tooltip ──
  const root = mountReactRoot(
    el,
    createElement(SettingsPanel, {
      tabs: controllers,
      initial: initialTab,
      root: el,
      preset: presetRegistry && {
        // The window reloads into the picked preset; until then it keeps showing this one.
        edited: createEditedPreset(presetRegistry, presetIdForWindow(), (state) =>
          onEditTarget(boundId ?? state.active),
        ),
        petWindows,
        onEditTarget,
        agentSettings,
        getPersona,
      },
      handle: tabs,
      onSelect: (id) => {
        if (id !== activeTab) {
          controllers[activeTab].left?.();
          activeTab = id;
        }
        controllers[id].entered?.();
      },
      tooltip,
      dropHost,
      search,
    }),
    { name: "settings-panel", title: "root_fallback.settings_title" },
  );

  const unbindTransportLinks = bindTransportLinks(el, () => {
    tabs.current?.select("connection");
    openAndFocus(el.querySelector(".yui-chat-type"));
  });

  const FOCUS_TARGETS: Record<SettingsFocus, string> = {
    chat_key: "#yui-chatkey-input",
    permissions: ".yui-screenshot-switch",
    voice_input: ".yui-voice-switch",
    noticing: NOTICING_TARGET,
    noticing_key: DECISION_KEY_TARGET,
    noticing_picture: NOTICING_PICTURE_TARGET,
  };

  // ── shell (open/close lifecycle) ──
  const shell = createPanelShell({
    root: el,
    closeWindow: onCloseWindow,
    onOpen: () => {
      delegationFeed.sync();
      eachTab(controllers, "refresh");
      const selected = (tabs.current?.selected() ?? initialTab) as SettingsTab;
      controllers[selected].entered?.();
      refreshVoiceList?.();
    },
    onClose: () => {
      eachTab(controllers, "close");
      tooltip.current?.close();
    },
  });

  function openPanel(request?: PageRequest): void {
    const tab = request?.page;
    const known = !!tab && !!tabs.current?.select(tab);
    if (!known) search.current?.clear();
    shell.open();
    closeAdvanced(el);
    // open() lands focus on the first control; move it to the tab or field the caller asked for.
    if (known) tabs.current?.focus(tab, { focusVisible: false });
    if (request?.focus) openAndFocus(el.querySelector(FOCUS_TARGETS[request.focus]));
  }

  function selectedTab(): SettingsTab {
    return (tabs.current?.selected() ?? initialTab) as SettingsTab;
  }

  // The panel fills its window, so it opens at once.
  shell.open();

  // A plain sequence: the first cleanup that throws stops the rest, and the panel stays mounted.
  function dispose(): void {
    // The typed keys and endpoints land first: the locale remount and the window's teardown rely on it.
    eachTab(controllers, "close");
    eachTab(controllers, "dispose");
    delegationFeed.dispose();
    unbindTransportLinks();
    stopTextScale();
    root.unmount();
    shell.dispose();
    el.remove();
  }

  return {
    el,
    open: openPanel,
    selectedTab,
    dispose,
  };
}
