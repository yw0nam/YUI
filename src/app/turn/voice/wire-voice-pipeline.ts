/** Wires filler, TTS, and speech playback to the turn lifecycle. */
import type { AppConfig } from "../../../config/load";
import type { FillerTier } from "../../../config/validators/filler";
import type { EmotionId, EndpointsConfig, OutputState, UtteranceIdentity } from "../../../contract";
import type { TurnFailure } from "../../../dispatcher/backend/backend-caller";
import type { TurnLog } from "../../../dispatcher/turn/turn";
import type { TurnOutput } from "../../../dispatcher/turn/turn-output";
import { selectFetch } from "../../../io/http/select-fetch";
import type { ServerCheck } from "../../../io/http/server-check";
import { createFillerAudioCache } from "../../../io/voice/filler/filler-audio-cache";
import { createFillerLoop, type FillerLoop } from "../../../io/voice/filler/filler-loop";
import {
  effectiveFillerPool,
  fillerLineKey,
  fillerSubmissions,
  phraseSentences,
} from "../../../io/voice/filler/filler-pool";
import type { SttVad } from "../../../io/voice/stt-vad";
import { createWebAudioSink } from "../../../io/voice/tts/audio-player";
import { createReadings } from "../../../io/voice/tts/readings";
import { createSpeechPlayback, type SpeechPlayback } from "../../../io/voice/tts/speech-playback";
import { type SpokenSplit, TTS_SKIP } from "../../../io/voice/tts/tts-pipeline";
import {
  createTtsProvider,
  type ServerVoiceSchemaReader,
  type TtsSynthOptions,
} from "../../../io/voice/tts/tts-synth";
import { createVoiceGate } from "../../../io/voice/tts/voice-gate";
import { isNoVoice, type SpeakerOption } from "../../../io/voice/voices/speaker-selection";
import type { VoiceListOutcome } from "../../../io/voice/voices/voice-list-refresh";
import type { Renderer } from "../../../renderer";
import {
  ARMCHAIR_FILLER_TIERS,
  effectiveFillerEmotion,
} from "../../../settings/voice/filler-emotions";
import type { FillerSettings } from "../../../settings/voice/filler-settings";
import type { ReadingsSettings } from "../../../settings/voice/readings-settings";
import type { TtsParamsSettings } from "../../../settings/voice/tts-params/tts-params-settings";
import type { VoiceInputStatus } from "../../../ui/chips/voice-input-status";
import type { Surfaces } from "../../../ui/surfaces/surfaces";
import { createSpeakTurn } from "./speak-turn";
import { createTtsReach, type TtsReach, voiceOutputOf } from "./tts-reach";

type VoiceRenderer = Pick<
  Renderer,
  | "setMouthOpen"
  | "stopMouth"
  | "showFace"
  | "showFaceIfResting"
  | "showFaceBeneath"
  | "showReactionMark"
  | "playMotion"
  | "endStateMotion"
  | "setAttentionPhase"
>;

type VoiceSurfaces = Pick<
  Surfaces,
  "beginSpeech" | "pushSpeech" | "endSpeech" | "finishSpeech" | "restoreSpeech" | "speechPlayback"
>;

interface VoicePipelineDeps {
  renderer: VoiceRenderer;
  surfaces: VoiceSurfaces;
  turnLog: TurnLog;
  getEndpoints: () => EndpointsConfig;
  getFillerConfig: () => AppConfig["filler"];
  getTtsApiKey: () => Promise<string | undefined>;
  getSttApiKey: () => Promise<string | undefined>;
  ttsSettings: { get(): { enabled: boolean } };
  oneVoiceSettings: { get(): { enabled: boolean } };
  lipsyncSettings: { get(): { gain: number } };
  fillerSettings: {
    get(): FillerSettings;
    subscribe?(cb: (s: FillerSettings) => void): () => void;
  };
  readingsSettings: {
    get(): ReadingsSettings;
    subscribe?(cb: (s: ReadingsSettings) => void): () => void;
  };
  /** Each character's TTS parameter values, read for each synthesis. */
  ttsParamsSettings: { get(): TtsParamsSettings };
  vadSettings: { get(): { silenceMs: number; bargeIn: boolean } };
  speakerSelection: { getActive(): SpeakerOption };
  /** The window's server-discovered voice schema for the live provider and model. */
  getServerVoiceSchema: ServerVoiceSchemaReader;
  refreshVoiceList: () => Promise<VoiceListOutcome>;
  checkTtsServer: () => Promise<ServerCheck | null>;
  voiceInputStatus: Pick<VoiceInputStatus, "set" | "get" | "subscribe">;
  onVoiceSegment: (text: string) => void;
  /** A backend utterance opened. */
  onUtteranceStart: (identity: UtteranceIdentity) => void;
  /** The reported identity names the utterance that closes. */
  onUtteranceEnd: (
    ended: "complete" | "interrupted",
    split: SpokenSplit | undefined,
    identity: UtteranceIdentity,
  ) => void;
  /** The user talked over the reply — the renders still to come for it are dropped. */
  onBargeIn?: () => void;
  /** A sustained user utterance began, barge-in or not. */
  onSpeechActive?: () => void;
  /** Whether speech is still owed, after each playback change. */
  onAudioOwed?: (owed: boolean) => void;
  /** Whether the line opening now is only written in the bubble; a client-side phrase has no identity. */
  isWritten: (identity?: UtteranceIdentity) => boolean;
  /** An ambient stroll is moving the window — thinking and cue-less speech leave the body to it. */
  isStrolling: () => boolean;
  /** Whether the Focus armchair has her dozing, which picks the filler opening tier. */
  isDozing: () => boolean;
}

export interface VoicePipeline {
  speechPlayback: SpeechPlayback;
  turnOutput: TurnOutput;
  /** Speaks a phrase for a failed user turn (network_stall → timeout pool, network_drop →
   * unreachable pool); every other reason is a no-op. Sibling to turnOutput so bootstrap's
   * onUserTurnFailed stays a one-liner regardless of the existing inline/voice error routing. */
  speakFailure: (reason: TurnFailure) => void;
  /** Notifies on a backend utterance sentence's synth rejection that is not a TTS_SKIP. Returns an unsubscribe. */
  onSynthFailure(cb: () => void): () => void;
  /** Notifies on each sentence start, or a reply's first unvoiced sentence. Returns an unsubscribe. */
  onSentenceStart(cb: () => void): () => void;
  /** Notifies when her voice starts speaking and when it stops. Returns an unsubscribe. */
  onSpeaking(cb: (speaking: boolean) => void): () => void;
  /** Notifies whether the TTS server answered a list request, a synth, or a Reconnect. */
  onTtsReach(cb: (reach: TtsReach) => void): () => void;
  /** Checks the TTS server again; resolves whether it answered. */
  reconnectTts(): Promise<boolean>;
  /** True when TTS is on, a TTS URL is configured, the server is not marked unreachable and her voice was found. */
  voiceAvailable(): boolean;
  /** Whether the voice can speak: off, on, or unreachable. */
  voiceStatus(): OutputState["voice"];
  /** The live provider's voice direction for an emotion; undefined when it has none. */
  voiceForEmotion(emotion: EmotionId): Record<string, unknown> | undefined;
  /** A stroll ended while a turn is still thinking — the thinking loop takes the body back. */
  resumeThinking: () => void;
  /** The gate speech playback asks before a co-speech gesture, read when asked. */
  setGestureGate: (canGesture: () => boolean) => void;
  /** The thinking filler's pause while her Ask performance plays, and its resume. */
  filler: Pick<FillerLoop, "pause" | "resume">;
  /** Ends a sleep-talk hold and speaks the waking line for the depth she woke from. */
  wake: (depth: "light" | "deep" | null) => void;
  /** Says one sleep-talk line as an aside; resolves when it ended or was cut. */
  sleepTalk: () => Promise<unknown>;
  /** True while the sleep_talk pool has a line. */
  talksInSleep: () => boolean;
  /** Ungated barge-in: interrupts speech and cuts the active reply. */
  bargeIn: () => void;
  /** Push-to-talk holds the listening attention phase while the shortcut is held. */
  setPushToTalkHeld: (held: boolean) => void;
  createSttEngine: () => Promise<SttVad>;
  dispose: () => void;
}

/**
 * Voice-pipeline core: TTS synth with a session-scoped filler audio cache, speech playback,
 * TTFT filler loop, thinking-turn handlers, and the STT/VAD engine factory incl. barge-in.
 * All config/settings reads are lazy (call-time) so hot-reload and slider edits take effect
 * without rewiring. The caller registers HMR teardown via the returned dispose().
 */
export function wireVoicePipeline(deps: VoicePipelineDeps): VoicePipeline {
  const provider = createTtsProvider({
    getEndpoints: deps.getEndpoints,
    getActiveSpeaker: () => deps.speakerSelection.getActive(),
    getTtsParams: () => deps.ttsParamsSettings.get(),
    getApiKey: deps.getTtsApiKey,
    selectFetch,
    getServerVoiceSchema: deps.getServerVoiceSchema,
  });

  const effectiveFiller = () =>
    effectiveFillerPool(deps.fillerSettings.get(), deps.getFillerConfig());

  const emotionOf = (tier: FillerTier) =>
    effectiveFillerEmotion(deps.fillerSettings.get().customEmotions, deps.getFillerConfig(), tier);

  const voiceOf = (tier: FillerTier): Record<string, unknown> | undefined => {
    const emotion = emotionOf(tier);
    return emotion === undefined ? undefined : provider.voiceForEmotion(emotion);
  };

  const readings = createReadings(() => deps.readingsSettings.get().text);
  const reach = createTtsReach(deps);
  const hasTtsUrl = (): boolean => Boolean(deps.getEndpoints().tts_base_url);
  const voiceStatus = () =>
    voiceOutputOf({
      enabled: deps.ttsSettings.get().enabled,
      hasUrl: hasTtsUrl(),
      reachable: reach.isReachable(),
      noVoice: reach.isVoiceMissing() && isNoVoice(deps.speakerSelection.getActive().id),
    });

  const fillerCache = createFillerAudioCache({
    synth: async (input, signal, opts) => {
      const wav = await provider.synth(readings.apply(input), signal, opts);
      reach.report("ok");
      return wav;
    },
    // Keyed by sentence and voice, so an emotion or schema change evicts only the lines it affects.
    submissions: () => fillerSubmissions(effectiveFiller(), voiceOf),
    voiceOf,
    // Only what changes the rendered audio — a change here stales every entry. Editing the pool
    // leaves the key alone and evicts per phrase instead.
    // The active speaker's persisted revision is folded in on top of the provider's paramsKey()
    // so a re-upload of the clip behind an unchanged speaker id — including one committed in the
    // settings window — invalidates this window's cache too.
    paramsKey: () => {
      const revision = deps.speakerSelection.getActive().revision ?? 0;
      return [provider.paramsKey(), revision, readings.text()].join("\n");
    },
  });

  // Skip guards stay outside the cache so a cached phrase can never outlive the reason to stay silent.
  const synth = async (
    input: string,
    signal?: AbortSignal,
    opts?: TtsSynthOptions,
  ): Promise<ArrayBuffer> => {
    // TTS inactive (toggle OFF or server unset) quietly skips — expressions/motions, bubble unchanged.
    if (!deps.ttsSettings.get().enabled) return Promise.reject(TTS_SKIP);
    if (!(await reach.ensureSpeaker(provider.isReady, hasTtsUrl))) return Promise.reject(TTS_SKIP);
    return fillerCache.synth(input, signal, opts);
  };

  // Warms the failure lines into fillerCache ahead of ever needing them — a network_stall/drop
  // is exactly the moment a live TTS round-trip is least welcome. Fire-and-forget: a skip/error
  // here just means that phrase synthesizes live instead, same as any other uncached filler text.
  //
  // Guarded twice: a no-op when the sentence set hasn't changed since the last prewarm (so a
  // settings notify that doesn't touch timeout/unreachable costs nothing), and debounced so a
  // burst of edits (typing in the settings textarea) synthesizes once, not once per keystroke.
  // The very first prewarm (at wire time) skips the debounce — a failure line should already be
  // cached at startup, not still waiting out a timer nothing has edited yet.
  const PREWARM_DEBOUNCE_MS = 2000;
  let lastPrewarmedKey: string | undefined;
  let prewarmTimer: ReturnType<typeof setTimeout> | undefined;
  let hasPrewarmedOnce = false;

  function prewarmFailureLines(): void {
    const pool = effectiveFiller();
    const lines = new Map<string, { sentence: string; tier: "timeout" | "unreachable" }>();
    for (const tier of ["timeout", "unreachable"] as const) {
      for (const phrase of pool[tier]) {
        for (const sentence of phraseSentences(phrase)) {
          lines.set(fillerLineKey(sentence, voiceOf(tier)), { sentence, tier });
        }
      }
    }
    const key = [readings.text(), ...[...lines.keys()].sort()].join("\n");
    if (key === lastPrewarmedKey) return;
    if (prewarmTimer !== undefined) clearTimeout(prewarmTimer);
    const run = (): void => {
      prewarmTimer = undefined;
      lastPrewarmedKey = key;
      for (const { sentence, tier } of lines.values()) {
        if (fillerCache.has(sentence, tier)) continue;
        void synth(sentence, undefined, { tier }).catch(() => {});
      }
    };
    if (!hasPrewarmedOnce) {
      hasPrewarmedOnce = true;
      run();
    } else {
      prewarmTimer = setTimeout(run, PREWARM_DEBOUNCE_MS);
    }
  }
  prewarmFailureLines();
  const unsubscribeFillerSettings = deps.fillerSettings.subscribe?.(() => prewarmFailureLines());
  const unsubscribeReadings = deps.readingsSettings.subscribe?.(() => prewarmFailureLines());

  // Filler loop speaks via speechPlayback (speak), playback completion (onPlaybackEnd) triggers
  // the loop's next iteration — mutual reference, break the cycle with a forward let.
  let fillerLoop: FillerLoop | undefined;
  // Listeners registered through the VoicePipeline interface, notified beside the filler loop's
  // own degradation, only for real synth rejections of backend speech (not filler or TTS_SKIP).
  const synthFailureListeners = new Set<() => void>();
  const sentenceStartListeners = new Set<() => void>();
  const speakingListeners = new Set<(speaking: boolean) => void>();
  let gestureGate: (() => boolean) | undefined;
  const speechPlayback = createSpeechPlayback({
    renderer: deps.renderer,
    surfaces: deps.surfaces,
    asideEmotion: (tier) => (ARMCHAIR_FILLER_TIERS.has(tier) ? undefined : emotionOf(tier)),
    canGesture: () => gestureGate?.() === true,
    onPlaybackEnd: () => fillerLoop?.onUtteranceDone(),
    onSentenceStart: () => {
      for (const cb of [...sentenceStartListeners]) cb();
    },
    onSpeaking: (speaking) => {
      for (const cb of [...speakingListeners]) cb(speaking);
    },
    reportAudioOwed: (owed) => {
      deps.renderer.setAttentionPhase("speaking", owed);
      deps.turnLog.setAudioOwed(owed);
      deps.onAudioOwed?.(owed);
    },
    onUtteranceStart: (identity) => {
      reach.clear();
      deps.onUtteranceStart(identity);
    },
    onUtteranceEnd: deps.onUtteranceEnd,
    isWritten: deps.isWritten,
    pipeline: {
      sink: createWebAudioSink({ getGain: () => deps.lipsyncSettings.get().gain }),
      gate: createVoiceGate({ enabled: () => deps.oneVoiceSettings.get().enabled }),
      maxInflight: () => deps.getEndpoints().tts_max_inflight ?? 1,
      synth,
      // A dead TTS server would otherwise be retried once per gap for the whole thinking window.
      // Response-speech failures share the signal; the next thinking start clears it either way.
      onSynthFailure: (tracked, error) => {
        fillerLoop?.onSynthFailure();
        if (reach.synthFailed(error) && tracked) for (const cb of [...synthFailureListeners]) cb();
      },
    },
  });

  fillerLoop = createFillerLoop({
    speak: (text, tier) => speechPlayback.speakAside(text, tier),
    getPools: effectiveFiller,
    getTiming: () => ({
      gapMs: deps.getFillerConfig().gap_ms,
      jitterMs: deps.getFillerConfig().gap_jitter_ms,
      maxRepeats: deps.getFillerConfig().max_repeats,
      gapGrowth: deps.getFillerConfig().gap_growth,
      longWaitMs: deps.getFillerConfig().long_wait_ms,
    }),
    // All-or-nothing: one uncached sentence would put the whole phrase back on the dead server.
    // A phrase that submits nothing (emoji only) is not speakable either.
    isCached: (phrase, tier) => {
      const sentences = phraseSentences(phrase);
      return sentences.length > 0 && sentences.every((sentence) => fillerCache.has(sentence, tier));
    },
  });

  const speakTurn = createSpeakTurn({
    speechPlayback,
    fillerLoop,
    getPools: effectiveFiller,
    playMotion: (motion) => deps.renderer.playMotion(motion),
    isDozing: deps.isDozing,
    isStrolling: deps.isStrolling,
    bargeInEnabled: () => deps.vadSettings.get().bargeIn,
    onBargeIn: deps.onBargeIn,
    onSpeechActive: deps.onSpeechActive,
    endStateMotion: (id) => deps.renderer.endStateMotion(id),
    showFaceBeneath: (signal) => deps.renderer.showFaceBeneath(signal),
    setAttentionPhase: (phase, held) => deps.renderer.setAttentionPhase(phase, held),
  });

  // One owner for the listening attention phase: VAD speech or a push-to-talk hold keeps it on.
  let vadUserSpeech = false;
  let pttHeld = false;
  let listeningHeld = false;
  const applyListeningAttention = (): void => {
    const held = vadUserSpeech || pttHeld;
    if (held === listeningHeld) return;
    listeningHeld = held;
    deps.renderer.setAttentionPhase("listening", held);
  };

  async function createSttEngine(): Promise<SttVad> {
    const { createSttVad } = await import("../../../io/voice/stt-vad");
    return createSttVad({
      config: deps.getEndpoints,
      fetch: await selectFetch(),
      silenceMs: () => deps.vadSettings.get().silenceMs,
      getApiKey: deps.getSttApiKey,
      onVoiceSegment: deps.onVoiceSegment,
      onState: (state, detail) => deps.voiceInputStatus.set(state, detail),
      onSpeechActive: speakTurn.onSpeechActive,
      onUserSpeech: (active) => {
        vadUserSpeech = active;
        applyListeningAttention();
      },
    });
  }

  return {
    speechPlayback,
    turnOutput: speakTurn.turnOutput,
    speakFailure: speakTurn.speakFailure,
    resumeThinking: speakTurn.resumeThinking,
    setGestureGate(gate) {
      gestureGate = gate;
    },
    filler: { pause: fillerLoop.pause, resume: fillerLoop.resume },
    wake: speakTurn.wake,
    sleepTalk: speakTurn.sleepTalk,
    talksInSleep: () => effectiveFiller().sleep_talk.length > 0,
    bargeIn: speakTurn.bargeIn,
    setPushToTalkHeld(held) {
      pttHeld = held;
      applyListeningAttention();
    },
    createSttEngine,
    onSynthFailure(cb) {
      synthFailureListeners.add(cb);
      return () => void synthFailureListeners.delete(cb);
    },
    onSentenceStart(cb) {
      sentenceStartListeners.add(cb);
      return () => void sentenceStartListeners.delete(cb);
    },
    onSpeaking(cb) {
      speakingListeners.add(cb);
      return () => void speakingListeners.delete(cb);
    },
    onTtsReach: reach.onReach,
    reconnectTts: reach.reconnect,
    voiceAvailable: () => voiceStatus() === "on",
    voiceStatus,
    voiceForEmotion: (emotion) => provider.voiceForEmotion(emotion),
    dispose() {
      vadUserSpeech = false;
      pttHeld = false;
      applyListeningAttention();
      fillerLoop?.stop();
      speechPlayback.dispose();
      unsubscribeFillerSettings?.();
      unsubscribeReadings?.();
      if (prewarmTimer !== undefined) clearTimeout(prewarmTimer);
    },
  };
}
