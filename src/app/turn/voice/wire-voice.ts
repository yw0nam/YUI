/** The voice-input and turn-voice wiring; a bound window builds no capture. */
import type { AppConfig } from "../../../config/load";
import { STT_API_KEY_SECRET, TTS_API_KEY_SECRET } from "../../../config/secrets";
import type { AttachedThread, EndpointsConfig, UtteranceIdentity } from "../../../contract";
import {
  createPreviousTurn,
  type PreviousTurnSlot,
} from "../../../dispatcher/backend/previous-turn";
import { createQuotedTurn, type QuotedTurn } from "../../../dispatcher/turn/quoted-turn";
import { createTurnLog, type TurnLog } from "../../../dispatcher/turn/turn";
import { createWebSocketTurns, type WebSocketTurns } from "../../../dispatcher/turn/websocket-turn";
import type { ServerCheck } from "../../../io/http/server-check";
import type { SttVad } from "../../../io/voice/stt-vad";
import type { ServerVoiceSchemaReader } from "../../../io/voice/tts/tts-synth";
import type { SpeakerOption } from "../../../io/voice/voices/speaker-selection";
import type { VoiceListOutcome } from "../../../io/voice/voices/voice-list-refresh";
import type { Renderer } from "../../../renderer";
import type { SettingsStores } from "../../../settings/settings-stores";
import { createVoiceErrorDwell } from "../../../ui/chips/voice-error-dwell";
import type { VoiceInputStatus } from "../../../ui/chips/voice-input-status";
import { t } from "../../../ui/i18n";
import type { Surfaces } from "../../../ui/surfaces/surfaces";
import { type VoicePipeline, wireVoicePipeline } from "./wire-voice-pipeline";

/** Whether voice input was left on, kept across runs; a window that resumes nothing passes none. */
export interface VoicePersistence {
  get(): boolean;
  set(on: boolean): void;
}

/** A window that owns capture intent: the dwell reverts to its wish, and it hears when capture runs. */
export interface VoiceHost {
  wanted(): boolean;
  onCaptureStarted(): void;
  /** The engine could not start capture, whatever the cause. */
  onCaptureFailed(): void;
}

/** The voice pipeline as the bootstrap holds it, with the utterance starts and ends a caller can follow. */
export interface TurnVoice extends VoicePipeline {
  onUtteranceStart(cb: (identity: UtteranceIdentity) => void): () => void;
  onUtteranceEnd(
    cb: (identity: UtteranceIdentity, ended: "complete" | "interrupted") => void,
  ): () => void;
}

export function wireTurnVoice(deps: {
  bound?: boolean;
  renderer: Renderer;
  surfaces: Pick<
    Surfaces,
    | "beginSpeech"
    | "pushSpeech"
    | "endSpeech"
    | "finishSpeech"
    | "restoreSpeech"
    | "speechPlayback"
    | "quoteUser"
    | "quoteSignals"
    | "quoteTrigger"
    | "settleQuote"
    | "clearQuote"
    | "restoreInput"
  >;
  voiceInputStatus: VoiceInputStatus;
  voicePersistence?: VoicePersistence;
  voiceHost?: VoiceHost;
  ttsSettings: { get(): { enabled: boolean } };
  oneVoiceSettings: { get(): { enabled: boolean } };
  lipsyncSettings: { get(): { gain: number } };
  fillerSettings: SettingsStores["fillerSettings"];
  readingsSettings: SettingsStores["readingsSettings"];
  ttsParamsSettings: SettingsStores["ttsParamsSettings"];
  vadSettings: { get(): { silenceMs: number; bargeIn: boolean } };
  speakerSelection: { getActive(): SpeakerOption };
  /** The window's server-discovered voice schema for the live provider and model. */
  getServerVoiceSchema: ServerVoiceSchemaReader;
  /** Builds the voice pipeline; tests substitute it. */
  wireVoicePipeline?: typeof wireVoicePipeline;
  refreshVoiceList: () => Promise<VoiceListOutcome>;
  checkTtsServer: () => Promise<ServerCheck | null>;
  getEndpoints: () => EndpointsConfig;
  getConfig: () => AppConfig;
  /** Whether the line opening now is only written in the bubble; a client-side phrase has no identity. */
  isWritten: (identity?: UtteranceIdentity) => boolean;
  /** Whether an active hold drops unsolicited WebSocket playback. */
  isHeld?: () => boolean;
  /** Whether she is away or the screen is locked: a reminder the user asked for waits. */
  isSuspended?: () => boolean;
  getSecret: (name: string) => Promise<string | undefined>;
  submitVoice: (text: string) => void;
  /** A sustained user utterance began. */
  onVoiceTurnStart?: () => void;
  /** Whether speech is still owed, after each playback change. */
  onAudioOwed?: (owed: boolean) => void;
  /** Puts a failed turn's attached Threads back on the chat input; main's window only. */
  restoreThreads?: (threads: AttachedThread[]) => void;
  register: (teardown: () => void) => void;
}): {
  voice: TurnVoice;
  voiceInput: ReturnType<typeof wireVoiceInput>;
  voiceErrorDwell: ReturnType<typeof createVoiceErrorDwell>;
  turnLog: TurnLog;
  previousTurn: PreviousTurnSlot;
  quotedTurn: QuotedTurn;
  webSocketTurns: WebSocketTurns;
  setProactiveSource(source: { noteInteraction(ts?: number): void }): void;
  setStrolling(walker: { isStrolling(): boolean }): void;
  /** Binds the Focus armchair's doze depth, which picks the first filler line's tier. */
  bindDozeDepth(get: () => "light" | "deep" | null): void;
} {
  const {
    renderer,
    surfaces,
    voiceInputStatus,
    voicePersistence,
    voiceHost,
    ttsSettings,
    lipsyncSettings,
    fillerSettings,
    readingsSettings,
    vadSettings,
    speakerSelection,
    getEndpoints,
    getConfig,
    getSecret,
    submitVoice,
    register,
  } = deps;

  const voiceErrorDwell = createVoiceErrorDwell(voiceInputStatus, voiceHost);
  register(() => voiceErrorDwell.dispose());

  // Voice creation precedes sources, so interaction notes stay late-bound across that cycle.
  let proactiveSourceRef: { noteInteraction(ts?: number): void } | null = null;

  const voiceInput = wireVoiceInput({
    voiceInputStatus,
    voicePersistence,
    voiceHost,
    bound: deps.bound,
  });
  register(voiceInput.dispose);
  const turnLog = createTurnLog();
  const previousTurn = createPreviousTurn();
  const quotedTurn = createQuotedTurn({
    surfaces,
    turnLog,
    translate: t,
    restoreThreads: deps.restoreThreads,
  });
  register(quotedTurn.dispose);
  // Voice creation precedes the walker, so the stroll query stays late-bound across that cycle.
  let strollingRef: { isStrolling(): boolean } | null = null;
  let dozeDepthRef: (() => "light" | "deep" | null) | null = null;
  const webSocketTurns = createWebSocketTurns({
    isHeld: deps.isHeld,
    isSuspended: deps.isSuspended,
  });
  const utteranceStartListeners = new Set<Parameters<TurnVoice["onUtteranceStart"]>[0]>();
  const utteranceEndListeners = new Set<Parameters<TurnVoice["onUtteranceEnd"]>[0]>();
  const createPipeline = deps.wireVoicePipeline ?? wireVoicePipeline;
  const voice = createPipeline({
    renderer,
    surfaces,
    turnLog,
    isStrolling: () => strollingRef?.isStrolling() ?? false,
    dozeDepth: () => dozeDepthRef?.() ?? null,
    isWritten: deps.isWritten,
    getEndpoints,
    getFillerConfig: () => getConfig().filler,
    getTtsApiKey: () => getSecret(TTS_API_KEY_SECRET),
    getSttApiKey: () => getSecret(STT_API_KEY_SECRET),
    ttsSettings,
    oneVoiceSettings: deps.oneVoiceSettings,
    lipsyncSettings,
    fillerSettings,
    readingsSettings,
    ttsParamsSettings: deps.ttsParamsSettings,
    vadSettings,
    speakerSelection,
    getServerVoiceSchema: deps.getServerVoiceSchema,
    refreshVoiceList: deps.refreshVoiceList,
    checkTtsServer: deps.checkTtsServer,
    voiceInputStatus,
    onVoiceSegment: (text) => {
      submitVoice(text);
      proactiveSourceRef?.noteInteraction();
    },
    onUtteranceStart: (identity) => {
      previousTurn.utteranceStart(identity);
      quotedTurn.utteranceStart();
      for (const cb of utteranceStartListeners) cb(identity);
    },
    onUtteranceEnd: (ended, split, identity) => {
      previousTurn.utteranceEnd(ended, split, identity);
      for (const cb of utteranceEndListeners) cb(identity, ended);
    },
    onBargeIn: () => webSocketTurns.cut(),
    onAudioOwed: deps.onAudioOwed,
    onSpeechActive: deps.onVoiceTurnStart,
  });
  register(voice.dispose);

  return {
    voice: {
      ...voice,
      onUtteranceStart(cb) {
        utteranceStartListeners.add(cb);
        return () => utteranceStartListeners.delete(cb);
      },
      onUtteranceEnd(cb) {
        utteranceEndListeners.add(cb);
        return () => utteranceEndListeners.delete(cb);
      },
    },
    voiceInput,
    voiceErrorDwell,
    turnLog,
    previousTurn,
    quotedTurn,
    webSocketTurns,
    setProactiveSource(source) {
      proactiveSourceRef = source;
    },
    setStrolling(walker) {
      strollingRef = walker;
    },
    bindDozeDepth(get) {
      dozeDepthRef = get;
    },
  };
}

/**
 * STT/VAD voice-input lifecycle: start/stop driven by the voiceInputStatus store, on/off intent
 * persisted through the persistence port for next-run auto-resume, and the STT engine bound
 * post-config via setStt (which also auto-resumes if voice was left on last session). The engine's
 * submit/barge-in callbacks are wired at the createSttVad call site, not here — this seam only owns
 * the lifecycle.
 */
export function wireVoiceInput(deps: {
  bound?: boolean;
  voiceInputStatus: VoiceInputStatus;
  voicePersistence?: VoicePersistence;
  voiceHost?: VoiceHost;
}): {
  setStt: (stt: SttVad) => void;
  dispose: () => void;
} {
  const { voiceInputStatus, voicePersistence, voiceHost } = deps;
  if (deps.bound) return { setStt: () => {}, dispose: () => {} };
  let sttVad: SttVad | null = null;
  let ready = false;
  let startRequested = false;

  async function startVoiceInput(): Promise<void> {
    startRequested = true;
    if (!ready || !sttVad) return;
    try {
      await sttVad.start();
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Voice input failed";
      voiceInputStatus.set("error", detail);
      voiceHost?.onCaptureFailed();
      return;
    }
    // A stop() that landed while the capture started cancels it, and there is nothing to report.
    if (startRequested) voiceHost?.onCaptureStarted();
  }
  function stopVoiceInput(): void {
    startRequested = false;
    sttVad?.stop();
  }
  const unsubscribeStatus = voiceInputStatus.subscribe((snapshot) => {
    if (snapshot.state === "idle") {
      stopVoiceInput();
      return;
    }
    if (snapshot.state === "listening") {
      void startVoiceInput();
    }
  });
  // Persist voice input on/off intent — on if not idle. Used for auto-resume on next run.
  const unsubscribePersist = voiceInputStatus.subscribe((snapshot) => {
    voicePersistence?.set(snapshot.state !== "idle");
  });
  // Bind the STT engine once config is loaded; mark ready then auto-resume if left on last session.
  const setStt = (stt: SttVad): void => {
    sttVad = stt;
    ready = true;
    if (startRequested || voiceInputStatus.get().state !== "idle" || voicePersistence?.get()) {
      void startVoiceInput();
    }
  };
  const dispose = (): void => {
    unsubscribeStatus();
    unsubscribePersist();
    void sttVad?.dispose();
  };
  return { setStt, dispose };
}
