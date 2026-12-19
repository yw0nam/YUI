/**
 * STT + VAD — voice input pipeline.
 *
 * Responsibilities:
 *  - VAD (@ricky0123/vad-web, Silero+ONNX) detects speech start/end.
 *  - On speech end: encode Float32Array → WAV blob → POST to STT service.
 *  - Forward transcript to caller via onVoiceSegment.
 *
 * Voice mode is OFF by default. Call start() to activate.
 */

import { MicVAD } from "@ricky0123/vad-web";
import type { EndpointsConfig } from "../../contract";
import { createLogger } from "../../logger";
import { describeStartError } from "./mic-error";
import { encodeWav, MIC_CONSTRAINTS, releaseTracks, transcribe } from "./transcribe";

export { STT_REQUEST_TIMEOUT_MS } from "./transcribe";

const log = createLogger("stt-vad");

export type VoiceInputState = "idle" | "listening" | "asr" | "fired" | "error";

type SttVadRuntimeState = Exclude<VoiceInputState, "idle">;

const VAD_ASSET_PATH = "/vad/";

export interface SttVadOptions {
  /** A getter, so a live stt_base_url override is read on every request rather than pinned at construction. */
  config: () => EndpointsConfig;
  fetch?: typeof fetch;
  /**
   * Silence window in ms before speech end is declared. Default 1500.
   * A getter, so a live setting is read at each start() rather than pinned at construction.
   */
  silenceMs?: () => number;
  /** Called once per completed voice segment after STT succeeds. */
  onVoiceSegment: (text: string) => void;
  /** Reports client-side voice pipeline state for runtime UI. */
  onState?: (state: SttVadRuntimeState, detail?: string) => void;
  /**
   * Fires when a sustained utterance begins (past minSpeechFrames) — the barge-in trigger.
   * Distinct from onState('listening') which fires on raw speech-start.
   */
  onSpeechActive?: () => void;
  /** Reports whether user speech is being captured or transcribed; content-free. */
  onUserSpeech?: (active: boolean) => void;
  /** Resolves the STT server key (Bearer) per request. Omitted/empty → no auth header. */
  getApiKey?: () => Promise<string | undefined>;
}

export interface SttVad {
  /**
   * Load VAD and start listening (idempotent). Resolves once capture runs, or once a stop() or
   * dispose() that landed first has cancelled it; rejects with the failure's detail as the message.
   */
  start(): Promise<void>;
  /** Pause listening and release the mic, keeping the loaded model; a transcription still in flight is dropped. */
  stop(): void;
  /** Destroy VAD instance and release ONNX session. */
  dispose(): Promise<void>;
}

export function createSttVad(options: SttVadOptions): SttVad {
  const { config, onVoiceSegment, onState, getApiKey, onSpeechActive, onUserSpeech } = options;
  const fetchImpl = options.fetch ?? globalThis.fetch;

  let vad: Awaited<ReturnType<typeof MicVAD.new>> | null = null;
  let startPromise: Promise<void> | null = null;
  // The stream acquired for the VAD's next getStream/resumeStream call.
  let handoff: MediaStream | null = null;
  let capturing = false;
  // The latest start()/stop() outcome the caller asked for; a load or capture in flight applies it when it lands.
  let wanted = false;
  // Bumped by stop() and dispose(): a transcription that began under an older value is dropped.
  let generation = 0;
  let userSpeaking = false;
  let pending = 0;
  let userSpeechHeld = false;

  function updateUserSpeech(): void {
    const held = userSpeaking || pending > 0;
    if (held === userSpeechHeld) return;
    userSpeechHeld = held;
    onUserSpeech?.(held);
  }

  function resetUserSpeech(): void {
    userSpeaking = false;
    pending = 0;
    updateUserSpeech();
  }

  async function onSpeechEnd(audio: Float32Array): Promise<void> {
    userSpeaking = false;
    pending++;
    updateUserSpeech();
    const segmentGeneration = generation;
    const stale = (): boolean => segmentGeneration !== generation;
    onState?.("asr");
    const wav = encodeWav(audio);
    try {
      const result = await transcribe(wav, { config: config(), fetch: fetchImpl, getApiKey });
      if (stale()) return;
      if (!result.ok) {
        onState?.("error", result.detail);
        return;
      }
      onVoiceSegment(result.text);
      onState?.("fired");
    } catch (err) {
      if (stale()) return;
      log.warn("stt_error", { error: String(err) });
      const detail = err instanceof Error ? err.message : "STT request failed";
      onState?.("error", detail);
    } finally {
      if (!stale()) {
        pending = Math.max(0, pending - 1);
        updateUserSpeech();
      }
    }
  }

  function takeStream(): Promise<MediaStream> {
    const taken = handoff;
    handoff = null;
    return taken ? Promise.resolve(taken) : Promise.reject(new Error("no mic stream handed over"));
  }

  /** Drops a MicVAD that failed to start: an errored instance ignores later starts. */
  async function discard(instance: NonNullable<typeof vad>): Promise<void> {
    vad = null;
    try {
      await instance.destroy();
    } catch (err) {
      log.debug("discard_failed", { error: String(err) });
    }
  }

  async function run(): Promise<void> {
    try {
      if (vad === null) {
        vad = await MicVAD.new({
          redemptionMs: options.silenceMs?.() ?? 1500,
          baseAssetPath: VAD_ASSET_PATH,
          onnxWASMBasePath: VAD_ASSET_PATH,
          startOnLoad: false,
          // The wrapper acquires the stream, so a denied prompt never reaches the instance.
          getStream: takeStream,
          resumeStream: takeStream,
          onSpeechStart: () => onState?.("listening"),
          onSpeechRealStart: () => {
            onSpeechActive?.();
            userSpeaking = true;
            updateUserSpeech();
          },
          onSpeechEnd,
        });
      }
      if (!wanted || capturing) return;
      const instance = vad;
      const acquired = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
      if (!wanted) {
        releaseTracks(acquired);
        return;
      }
      handoff = acquired;
      try {
        await instance.start();
      } catch (err) {
        handoff = null;
        releaseTracks(acquired);
        await discard(instance);
        throw err;
      }
      capturing = true;
      // stop() landed while capture was starting; the pause releases it.
      if (!wanted) {
        capturing = false;
        void instance.pause();
      }
    } catch (err) {
      // getUserMedia / VAD asset load can fail (e.g. denied mic permission); surface the cause.
      log.warn("start_failed", { error: String(err) });
      const detail = describeStartError(err);
      onState?.("error", detail);
      throw new Error(detail);
    }
  }

  return {
    start(): Promise<void> {
      // Without stt_base_url, STT is unavailable — silently no-op.
      if (!config().stt_base_url) return Promise.resolve();
      wanted = true;
      // MicVAD.start() is itself idempotent (no-ops if already listening) and resumes cleanly from a
      // paused state, so a loaded instance is reused instead of reloaded.
      startPromise ??= run().finally(() => {
        startPromise = null;
      });
      return startPromise;
    },

    stop() {
      wanted = false;
      generation++;
      resetUserSpeech();
      if (startPromise === null) {
        capturing = false;
        void vad?.pause();
      }
    },

    async dispose() {
      wanted = false;
      generation++;
      resetUserSpeech();
      await startPromise?.catch(() => {});
      if (vad) {
        const instance = vad;
        vad = null;
        capturing = false;
        await instance.destroy().catch((err: unknown) => {
          log.debug("destroy_failed", { error: String(err) });
        });
      }
    },
  };
}
