/** Push-to-talk wiring: shortcut binding, AudioWorklet capture, STT upload, turn submit and attention. */

import type { EndpointsConfig } from "../../../contract";
import { selectFetch } from "../../../io/http/select-fetch";
import type { MicErrorCode } from "../../../io/voice/mic-error";
import {
  downsampleTo16k,
  encodeWav,
  MIC_CONSTRAINTS,
  releaseTracks,
  transcribe,
} from "../../../io/voice/transcribe";
import type { ShortcutBinding, ShortcutRegistry } from "../../../io/window/pet/shortcut-registry";
import { createLogger, type Logger } from "../../../logger";
import { createPushToTalk, type HoldCapture } from "../dispatcher/push-to-talk";
import type { RefusedShortcut } from "../io/refused-shortcut";

const log = createLogger("wire-push-to-talk");

const PCM_TAP_URL = "/voice/pcm-tap.worklet.js";
const PCM_TAP_PROCESSOR = "pcm-tap";

export interface PushToTalkWireDeps {
  registry: ShortcutRegistry;
  accelerator: string;
  getEndpoints: () => EndpointsConfig;
  getSttApiKey: () => Promise<string | undefined>;
  /** Open-mic VAD already owns the microphone. */
  openMicActive: () => boolean;
  /** A transcript is ready: submit it as a user voice turn. */
  submit: (text: string) => void;
  /** Interrupt speech and cut the active reply, regardless of the VAD barge-in setting. */
  bargeIn: () => void;
  onMicError?: (code: MicErrorCode) => void;
  /** STT returned no transcript or its request rejected. */
  onTranscribeFailed?(): void;
  /** Push-to-talk holds the listening attention phase while true. */
  onHeld?: (held: boolean) => void;
  onRegisterFailed?: (accelerator: string) => void;
  /** Where the accelerator the OS refused is reported. */
  refused?: Pick<RefusedShortcut, "set">;
  fetch?: typeof fetch;
  log?: Pick<Logger, "warn">;
}

/** Taps a mic stream through the same-origin pcm-tap worklet into mono Float32 chunks. */
function openAudioCapture(stream: MediaStream): HoldCapture {
  const context = new globalThis.AudioContext();
  const sampleRate = context.sampleRate;
  const chunks: Float32Array[] = [];
  let source: MediaStreamAudioSourceNode | null = null;
  let node: AudioWorkletNode | null = null;
  let silence: GainNode | null = null;
  let stopped = false;

  const ready = context.audioWorklet.addModule(PCM_TAP_URL).then(async () => {
    if (stopped) return;
    source = context.createMediaStreamSource(stream);
    node = new globalThis.AudioWorkletNode(context, PCM_TAP_PROCESSOR);
    node.port.onmessage = (event: MessageEvent<Float32Array>) => {
      if (!stopped) chunks.push(event.data);
    };
    silence = context.createGain();
    silence.gain.value = 0;
    source.connect(node);
    node.connect(silence);
    silence.connect(context.destination);
    await context.resume();
  });

  return {
    ready: () => ready,
    stop() {
      if (stopped) return { samples: new Float32Array(0), sampleRate };
      stopped = true;
      node?.port.close();
      try {
        node?.disconnect();
        source?.disconnect();
        silence?.disconnect();
      } catch (err) {
        log.warn("disconnect_failed", { error: String(err) });
      }
      releaseTracks(stream);
      void context.close().catch((err) => log.warn("close_failed", { error: String(err) }));
      const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const samples = new Float32Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        samples.set(chunk, offset);
        offset += chunk.length;
      }
      chunks.length = 0;
      return { samples, sampleRate };
    },
  };
}

export function wirePushToTalk(deps: PushToTalkWireDeps): ShortcutBinding {
  const logPort = deps.log ?? log;
  const ptt = createPushToTalk({
    getEndpoints: deps.getEndpoints,
    openMicActive: deps.openMicActive,
    getStream: () => navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS),
    stopTracks: releaseTracks,
    openCapture: openAudioCapture,
    transcribe: async (audio) => {
      const wav = encodeWav(downsampleTo16k(audio.samples, audio.sampleRate));
      const result = await transcribe(wav, {
        config: deps.getEndpoints(),
        fetch: deps.fetch ?? (await selectFetch()),
        getApiKey: deps.getSttApiKey,
      });
      return result.ok ? result.text : null;
    },
    submit: deps.submit,
    bargeIn: deps.bargeIn,
    onMicError: deps.onMicError,
    onTranscribeFailed: deps.onTranscribeFailed,
    log: logPort,
  });
  if (deps.onHeld) ptt.onHeld(deps.onHeld);

  const binding = deps.registry.bind((event) => {
    if (event.state === "Pressed") ptt.press();
    else if (event.state === "Released") ptt.release();
  }, deps.onRegisterFailed);

  let accelerator = deps.accelerator;
  let disposed = false;
  return {
    async apply(next) {
      if (next !== accelerator) {
        accelerator = next;
        ptt.cancel();
      }
      await binding.apply(next);
      deps.refused?.set(next !== "" && binding.current() !== next ? next : null);
    },
    current: () => binding.current(),
    async dispose() {
      if (disposed) return;
      disposed = true;
      ptt.dispose();
      await binding.dispose();
    },
  };
}
