/** Constructs and synchronises the persisted user-setting stores. */
import {
  createActiveHoursSettings,
  localStorageActiveHoursStorage,
} from "./active-hours/active-hours-settings";
import {
  createBasePaceSettings,
  localStorageBasePaceStorage,
} from "./active-hours/base-pace-settings";
import {
  createBubbleDisplaySettings,
  localStorageBubbleDisplayStorage,
} from "./appearance/bubble-display-settings";
import {
  createTextSizeSettings,
  localStorageTextSizeStorage,
} from "./appearance/text-size-settings";
import { createThemeSettings, localStorageThemeStorage } from "./appearance/theme-settings";
import { createCameraSettings, localStorageCameraStorage } from "./avatar/camera-settings";
import { createDominantHandSettings } from "./avatar/dominant-hand-settings";
import { createLipsyncSettings, localStorageLipsyncStorage } from "./avatar/lipsync-settings";
import {
  createMotionSettings,
  localStorageMotionSettingsStorage,
} from "./avatar/motions/motion-settings";
import { createUserMotions, localStorageUserMotionsStorage } from "./avatar/motions/user-motions";
import {
  createAgentNotifySettings,
  localStorageAgentNotifyStorage,
} from "./backend/agent-notify-settings";
import { createAgentSettings, localStorageAgentStorage } from "./backend/agent-settings";
import {
  createChatKeySettings,
  createSttKeySettings,
  createTtsKeySettings,
  localStorageChatKeyStorage,
} from "./backend/api-key-settings";
import {
  createContextWordingSettings,
  localStorageContextWordingStorage,
} from "./backend/context-wording-settings";
import {
  createEndpointsSettings,
  localStorageEndpointsStorage,
} from "./backend/endpoints-settings";
import {
  createGuardrailsSettings,
  localStorageGuardrailsStorage,
} from "./backend/guardrails-settings";
import {
  createSttServerSettings,
  localStorageSttServerStorage,
} from "./backend/stt-server-settings";
import { createWorkflowSettings, localStorageWorkflowStorage } from "./backend/workflow-settings";
import { createScreenKnobSettings, localStorageScreenKnobStorage } from "./capture/screen-settings";
import {
  createScreenshotSettings,
  localStorageScreenshotStorage,
} from "./capture/screenshot-settings";
import type { CueLocale } from "./cues/cue-list-settings";
import { createProactiveSettings, localStorageProactiveStorage } from "./cues/proactive-settings";
import { createScheduleSettings, localStorageScheduleStorage } from "./cues/schedule-settings";
import { createUserNameSettings, localStorageUserNameStorage } from "./identity/user-name-settings";
import { createMoodSwitch } from "./mood/mood-switch";
import { createDecisionHealthSettings } from "./noticing/decision-health-settings";
import { createDecisionKeySettings } from "./noticing/decision-key-settings";
import { createNoticingSettings, localStorageNoticingStorage } from "./noticing/noticing-settings";
import {
  createNoticingTimingSettings,
  localStorageNoticingTimingStorage,
} from "./noticing/noticing-timing-settings";
import {
  createSpeakingReasonsSettings,
  localStorageSpeakingReasonsStorage,
} from "./noticing/speaking-reasons-settings";
import {
  createMessageWindowSettings,
  localStorageMessageWindowStorage,
} from "./panels/message-window-settings";
import {
  createClampedIntSettings,
  createFlagSettings,
  localStorageStore,
  type PersistedStorage,
} from "./persisted-store";
import {
  createExcludedAppsSettings,
  localStorageExcludedAppsStorage,
} from "./playful/excluded-apps-settings";
import { createLastTogetherSettings } from "./presence/last-together-settings";
import { createRelationsSwitch } from "./relations/relations-switch";
import { createRestSettings, localStorageRestStorage } from "./rest/rest-settings";
import {
  createThreadReactionThresholdsSettings,
  localStorageThreadReactionThresholdsStorage,
} from "./threads/thread-reaction-thresholds-settings";
import {
  createThreadTurnsSettings,
  localStorageThreadTurnsStorage,
} from "./threads/thread-turns-settings";
import { createUnifiedChatSwitch } from "./unified/unified-chat-switch";
import { createFillerSettings, localStorageFillerStorage } from "./voice/filler-settings";
import {
  createPushToTalkSettings,
  localStoragePushToTalkStorage,
} from "./voice/push-to-talk-settings";
import { createReadingsSettings, localStorageReadingsStorage } from "./voice/readings-settings";
import {
  createTtsParamsSettings,
  localStorageTtsParamsStorage,
} from "./voice/tts-params/tts-params-settings";
import { createVadSettings, localStorageVadStorage } from "./voice/vad-settings";

export const createPresenceStore = (
  storage: PersistedStorage<{ value: number }> = localStorageStore("yui.presence"),
) =>
  createClampedIntSettings(
    { default: 180000, floor: 10000, ceil: Number.MAX_SAFE_INTEGER },
    { storage },
  );

/** Largest proactive gap the pacer accepts, in ms. */
export const PROACTIVE_GAP_MAX = 10_800_000;

/** Global proactive gap held after any turn start, in ms. 0 disables the pacer; ceiling is 3 h. */
export const createProactiveGapStore = (
  storage: PersistedStorage<{ value: number }> = localStorageStore("yui.proactive-pacer-gap"),
) => createClampedIntSettings({ default: 600000, floor: 0, ceil: PROACTIVE_GAP_MAX }, { storage });

// localStorage-backed settings/state stores. Pure instantiation — no wiring, no renderer,
// no dispatcher. bootstrap() destructures the bag and owns the wiring (renderer, storage-sync).
export function createSettingsStores(opts?: { locale?: CueLocale; now?: () => number }) {
  const screenshotSettings = createScreenshotSettings({
    storage: localStorageScreenshotStorage(),
  });
  // TTS voice output on/off. Default ON. When OFF, skip synth and show only expression/motion + speech bubble.
  const ttsSettings = createFlagSettings(true, { storage: localStorageStore("yui.tts") });
  // One voice at a time across pet windows: a window waits while another one speaks. Default ON.
  const oneVoiceSettings = createFlagSettings(true, {
    storage: localStorageStore("yui.one-voice"),
  });
  // STT voice-input on/off intent. Default OFF. If quit while on, auto-resumes on the next run.
  const sttSettings = createFlagSettings(false, { storage: localStorageStore("yui.stt") });
  // Idle power-saving (30fps cap) on/off. Default ON.
  const idleThrottleSettings = createFlagSettings(true, {
    storage: localStorageStore("yui.idle-throttle"),
  });
  // Step aside while Windows reports a presentation. Default ON.
  const stepAsidePresentationsSettings = createFlagSettings(true, {
    storage: localStorageStore("yui.step-aside-presentations"),
  });
  // Proactive-reaction (no interaction for N min → proactive.<id>) settings. Gates only source firing — subscriptions aren't stopped.
  const proactiveSettings = createProactiveSettings({
    storage: localStorageProactiveStorage(),
    locale: opts?.locale,
  });
  // Time-of-day greeting (HH:MM → schedule.<id>) settings.
  const scheduleSettings = createScheduleSettings({
    storage: localStorageScheduleStorage(),
    locale: opts?.locale,
  });
  const workflowSettings = createWorkflowSettings({
    storage: localStorageWorkflowStorage(),
  });
  // Frontmost-transition (screen-change) proactive turns on/off. Default OFF — it fires from what is on screen.
  const screenSettings = createFlagSettings(false, { storage: localStorageStore("yui.screen") });
  // User-edited screen-watch thresholds: localStorage overrides the bundled config (0 = fallback).
  const screenKnobSettings = createScreenKnobSettings({
    storage: localStorageScreenKnobStorage(),
  });
  // Agent notification on/off + listen port. Gates only source firing.
  const agentNotifySettings = createAgentNotifySettings({
    storage: localStorageAgentNotifyStorage(),
  });
  // Presence window threshold — "present when idle ≤ N ms". Shared by the firing sources.
  const presenceSettings = createPresenceStore();
  // Global quiet gap every proactive source waits out after a turn start.
  const proactiveGapSettings = createProactiveGapStore();
  const lipsyncSettings = createLipsyncSettings({
    storage: localStorageLipsyncStorage(),
  });
  const vadSettings = createVadSettings({ storage: localStorageVadStorage() });
  const agentSettings = createAgentSettings({
    storage: localStorageAgentStorage(),
  });
  // Device-wide "Your name": what {{user}} resolves to in every preset's card.
  const userNameSettings = createUserNameSettings({ storage: localStorageUserNameStorage() });
  // Device-wide theme: Dawn, Hearth, or the OS appearance.
  const themeSettings = createThemeSettings({ storage: localStorageThemeStorage() });
  // Device-wide Thread turns: which Thread updates give the main character a signals turn.
  const threadTurnsSettings = createThreadTurnsSettings({
    storage: localStorageThreadTurnsStorage(),
  });
  // Thread reactions on/off. Default ON. Off stops the main character reacting to a Thread state change.
  const threadReactionsSettings = createFlagSettings(true, {
    storage: localStorageStore("yui.thread-reactions"),
  });
  // Rest: the running choice and its end. Default off. Device-wide: holds every self-fired trigger in every window.
  const restSettings = createRestSettings({ storage: localStorageRestStorage() });
  // Device-wide Reaction thresholds: the waiting count and wait that start a Thread reaction without a chip tap.
  const threadReactionThresholdsSettings = createThreadReactionThresholdsSettings({
    storage: localStorageThreadReactionThresholdsStorage(),
  });
  // Device-wide text size: the scale every window applies to its text tokens.
  const textSizeSettings = createTextSizeSettings({ storage: localStorageTextSizeStorage() });
  // TTFT filler (thinking motion + filler utterance) settings. Both windows sync via wireStorageSync.
  const fillerSettings = createFillerSettings({
    storage: localStorageFillerStorage(),
    locale: opts?.locale,
  });
  // Per-character TTS parameters (Voice tuning). Each provider keeps its own; both windows sync via wireStorageSync.
  const ttsParamsSettings = createTtsParamsSettings({
    storage: localStorageTtsParamsStorage(),
  });
  // Per-character active hours: edited spans or null (the card's spans then apply). Both windows sync via wireStorageSync.
  const activeHoursSettings = createActiveHoursSettings({
    storage: localStorageActiveHoursStorage(),
  });
  // Device-wide base pace: multiplies each pet window's span pace.
  const basePaceSettings = createBasePaceSettings({
    storage: localStorageBasePaceStorage(),
  });
  // Device-wide pronunciation list: rewrites the text sent to the TTS service, never the bubble.
  const readingsSettings = createReadingsSettings({ storage: localStorageReadingsStorage() });
  // Device-wide speech bubble display mode: recede (default), keep until dismissed, or voice only.
  const bubbleDisplaySettings = createBubbleDisplaySettings({
    storage: localStorageBubbleDisplayStorage(),
  });
  // Docked/popped message window plus its last outer position. The mode is edited from the
  // settings window too, so it broadcasts; the position is merged over storage on every write.
  const messageWindowSettings = createMessageWindowSettings({
    storage: localStorageMessageWindowStorage(),
  });
  // User-edited endpoint overrides: localStorage overrides the bundled config (empty value = fallback).
  const endpointsSettings = createEndpointsSettings({
    storage: localStorageEndpointsStorage(),
  });
  // Runtime chat API key override: localStorage overrides the build-time key (empty value = fallback). Value is secret.
  const chatKeySettings = createChatKeySettings({
    storage: localStorageChatKeyStorage(),
  });
  // Runtime STT/openai-TTS key overrides (localStorage). Empty value = .env.local fallback. Values are secret.
  const sttKeySettings = createSttKeySettings();
  const ttsKeySettings = createTtsKeySettings();
  // Device-wide STT server (address, model, language): every character reads the one the user entered.
  const sttServerSettings = createSttServerSettings({ storage: localStorageSttServerStorage() });
  // Camera zoom: applies the persisted scale at boot and streams every change (wheel/cross-window) to the renderer.
  const cameraSettings = createCameraSettings({
    storage: localStorageCameraStorage(),
  });
  // Cursor gaze-tracking on/off. Default ON. Streams every change (toggle/cross-window) to the renderer.
  const gazeSettings = createFlagSettings(true, { storage: localStorageStore("yui.gaze") });
  // Tool panels on/off. Default ON. Device-wide: every pet window follows one switch.
  const toolPanelsSettings = createFlagSettings(true, {
    storage: localStorageStore("yui.tool-panels"),
  });
  // Reaction marks on/off. Default ON. Device-wide: every pet window follows one switch.
  const reactionMarksSettings = createFlagSettings(true, {
    storage: localStorageStore("yui.reaction-marks"),
  });
  // Mouth tape on/off. Default ON. Device-wide: every pet window follows one switch.
  const mouthTapeSettings = createFlagSettings(true, {
    storage: localStorageStore("yui.mouth-tape"),
  });
  // Per character: the hand she works tool panels with.
  const dominantHandSettings = createDominantHandSettings({
    storage: localStorageStore("yui.dominant-hand"),
  });
  // Ambient window climbing on/off. Default ON. Off takes her off the wall and stops scheduling.
  const climbSettings = createFlagSettings(true, { storage: localStorageStore("yui.climb") });
  // Falling on/off. Default ON. Off leaves a character released mid-air where she was dropped.
  const fallSettings = createFlagSettings(true, { storage: localStorageStore("yui.fall") });
  // Launch entrance on/off. Default ON. Off skips climbing up from the bottom edge at launch.
  const entranceSettings = createFlagSettings(true, { storage: localStorageStore("yui.entrance") });
  // First-run onboarding hint — flag shown only once.
  // enabled === onboarding hint already seen.
  const hintSettings = createFlagSettings(false, { storage: localStorageStore("yui.hint") });
  // enabled === the start at login question was already asked on this device.
  const loginQuestionSettings = createFlagSettings(false, {
    storage: localStorageStore("yui.login-question"),
  });
  // enabled === the Things to do pointer line was already shown on this device.
  const thingsPointerSettings = createFlagSettings(false, {
    storage: localStorageStore("yui.things-pointer"),
  });
  // User-edited guardrail rate-limit caps: localStorage overrides the bundled config (0 = fallback).
  const guardrailsSettings = createGuardrailsSettings({
    storage: localStorageGuardrailsStorage(),
  });
  // Device-wide custom motion clip library shared by every character.
  const userMotions = createUserMotions({ storage: localStorageUserMotionsStorage() });
  // Per-character motion overrides and switches over the built-in and custom clips.
  const motionSettings = createMotionSettings({ storage: localStorageMotionSettingsStorage() });
  // Relations on/off. Default ON. Device-wide: every preset's relations follow one switch.
  const relationsSwitch = createRelationsSwitch();
  // Mood on/off. Default ON. Device-wide: every preset's Mood follows one switch.
  const moodSwitch = createMoodSwitch();
  // Unified chat window on/off. Default OFF. Device-wide: main opens it while two or more presets are open.
  const unifiedChatSwitch = createUnifiedChatSwitch();
  // The user's last presence (epoch ms) for the milestone payload and yui.state. Each pet window
  // records its own present ticks, so it stays local: no broadcast per minute.
  const lastTogetherSettings = createLastTogetherSettings();
  // Device-wide overrides for editable client_context line wording; Developer Tools writes, pet windows read.
  const contextWordingSettings = createContextWordingSettings({
    storage: localStorageContextWordingStorage(),
  });
  // Device-wide Let her act up switch (menu resistance and control reactions). Default ON.
  const playfulReactionsSettings = createFlagSettings(true, {
    storage: localStorageStore("yui.playful-reactions"),
  });
  // Device-wide switch: her idle push may move other apps' windows. Default OFF.
  const windowPushOtherAppsSettings = createFlagSettings(false, {
    storage: localStorageStore("yui.window-push-other-apps"),
  });
  // Device-wide excluded apps: playful reactions pause while any of these is frontmost.
  const excludedAppsSettings = createExcludedAppsSettings({
    storage: localStorageExcludedAppsStorage(),
  });
  // Device-wide push-to-talk shortcut: null = bundled value applies, "" = off.
  const pushToTalkSettings = createPushToTalkSettings({
    storage: localStoragePushToTalkStorage(),
  });
  // Device-wide noticing switch, its per-provider decision keys and each character's speaking reasons.
  const decisionKeySettings = createDecisionKeySettings();
  const decisionHealthSettings = createDecisionHealthSettings({ now: opts?.now });
  const noticingSettings = createNoticingSettings({
    keys: decisionKeySettings,
    health: decisionHealthSettings,
    storage: localStorageNoticingStorage(),
  });
  // Device-wide noticing times: localStorage overrides the defaults (0 = fallback).
  const noticingTimingSettings = createNoticingTimingSettings({
    storage: localStorageNoticingTimingStorage(),
  });
  const speakingReasonsSettings = createSpeakingReasonsSettings({
    storage: localStorageSpeakingReasonsStorage(),
    locale: opts?.locale,
    now: opts?.now,
  });
  // enabled === the one-time noticing question was already asked on this device.
  const noticingAskedSettings = createFlagSettings(false, {
    storage: localStorageStore("yui.noticing-asked"),
  });

  return {
    screenshotSettings,
    ttsSettings,
    oneVoiceSettings,
    sttSettings,
    idleThrottleSettings,
    stepAsidePresentationsSettings,
    proactiveSettings,
    scheduleSettings,
    workflowSettings,
    screenSettings,
    screenKnobSettings,
    agentNotifySettings,
    presenceSettings,
    proactiveGapSettings,
    lipsyncSettings,
    vadSettings,
    agentSettings,
    userNameSettings,
    themeSettings,
    threadTurnsSettings,
    threadReactionsSettings,
    restSettings,
    threadReactionThresholdsSettings,
    textSizeSettings,
    fillerSettings,
    ttsParamsSettings,
    activeHoursSettings,
    basePaceSettings,
    readingsSettings,
    bubbleDisplaySettings,
    messageWindowSettings,
    endpointsSettings,
    chatKeySettings,
    sttKeySettings,
    sttServerSettings,
    ttsKeySettings,
    cameraSettings,
    gazeSettings,
    toolPanelsSettings,
    reactionMarksSettings,
    mouthTapeSettings,
    dominantHandSettings,
    climbSettings,
    fallSettings,
    entranceSettings,
    hintSettings,
    loginQuestionSettings,
    thingsPointerSettings,
    guardrailsSettings,
    userMotions,
    motionSettings,
    relationsSwitch,
    moodSwitch,
    unifiedChatSwitch,
    lastTogetherSettings,
    contextWordingSettings,
    playfulReactionsSettings,
    windowPushOtherAppsSettings,
    excludedAppsSettings,
    pushToTalkSettings,
    noticingSettings,
    noticingTimingSettings,
    decisionKeySettings,
    decisionHealthSettings,
    speakingReasonsSettings,
    noticingAskedSettings,
  };
}

export type SettingsStores = ReturnType<typeof createSettingsStores>;

/** A settings store that participates in cross-window broadcast and reload. */
export type SyncedStore = {
  subscribe(cb: () => void): () => void;
  reloadFromStorage(): void;
};

/** Cross-window sync participation: every non-local store reloads on a remote change, "broadcast" also emits its own edits. */
type SyncMode = "local" | "broadcast";

/** Exported so a test can assert totality against the store bag's actual keys. */
export const SYNC_MODE: Record<keyof SettingsStores, SyncMode> = {
  screenshotSettings: "broadcast",
  ttsSettings: "broadcast",
  oneVoiceSettings: "broadcast",
  sttSettings: "local",
  idleThrottleSettings: "broadcast",
  stepAsidePresentationsSettings: "broadcast",
  proactiveSettings: "broadcast",
  scheduleSettings: "broadcast",
  workflowSettings: "broadcast",
  screenSettings: "broadcast",
  screenKnobSettings: "broadcast",
  agentNotifySettings: "broadcast",
  presenceSettings: "broadcast",
  proactiveGapSettings: "broadcast",
  lipsyncSettings: "broadcast",
  vadSettings: "broadcast",
  agentSettings: "broadcast",
  userNameSettings: "broadcast",
  themeSettings: "broadcast",
  threadTurnsSettings: "broadcast",
  threadReactionsSettings: "broadcast",
  restSettings: "broadcast",
  threadReactionThresholdsSettings: "broadcast",
  textSizeSettings: "broadcast",
  fillerSettings: "broadcast",
  ttsParamsSettings: "broadcast",
  activeHoursSettings: "broadcast",
  basePaceSettings: "broadcast",
  readingsSettings: "broadcast",
  bubbleDisplaySettings: "broadcast",
  messageWindowSettings: "broadcast",
  endpointsSettings: "broadcast",
  chatKeySettings: "broadcast",
  sttKeySettings: "broadcast",
  sttServerSettings: "broadcast",
  ttsKeySettings: "broadcast",
  cameraSettings: "broadcast",
  gazeSettings: "broadcast",
  toolPanelsSettings: "broadcast",
  reactionMarksSettings: "broadcast",
  mouthTapeSettings: "broadcast",
  dominantHandSettings: "broadcast",
  climbSettings: "broadcast",
  fallSettings: "broadcast",
  entranceSettings: "broadcast",
  hintSettings: "local",
  loginQuestionSettings: "local",
  thingsPointerSettings: "local",
  guardrailsSettings: "broadcast",
  userMotions: "broadcast",
  motionSettings: "broadcast",
  relationsSwitch: "broadcast",
  moodSwitch: "broadcast",
  unifiedChatSwitch: "broadcast",
  lastTogetherSettings: "local",
  contextWordingSettings: "broadcast",
  playfulReactionsSettings: "broadcast",
  windowPushOtherAppsSettings: "broadcast",
  excludedAppsSettings: "broadcast",
  pushToTalkSettings: "broadcast",
  noticingSettings: "broadcast",
  noticingTimingSettings: "broadcast",
  decisionKeySettings: "broadcast",
  decisionHealthSettings: "broadcast",
  speakingReasonsSettings: "broadcast",
  noticingAskedSettings: "local",
};

/** Stores that reload on a remote signal — the `storage` event and a bridge settings-changed alike. */
export function reloadSyncStores(
  stores: SettingsStores,
): ReadonlyArray<{ reloadFromStorage(): void }> {
  return (Object.keys(stores) as Array<keyof SettingsStores>)
    .filter((key) => SYNC_MODE[key] !== "local")
    .map((key) => stores[key]);
}

/** Stores whose local edits emit a cross-window settings-changed event. */
export function broadcastSyncStores(stores: SettingsStores): SyncedStore[] {
  return (Object.keys(stores) as Array<keyof SettingsStores>)
    .filter((key) => SYNC_MODE[key] === "broadcast")
    .map((key) => stores[key]);
}
