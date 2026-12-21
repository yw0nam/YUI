/** Whether the pet's TTS server answers: the voice list retry, the reach synths report, and Reconnect. */

import type { OutputState } from "../../../contract";
import type { ServerCheck } from "../../../io/http/server-check";
import { TtsUnreachableError } from "../../../io/voice/tts-providers/tts-provider-adapter";
import type { VoiceListOutcome } from "../../../io/voice/voices/voice-list-refresh";

export type TtsReach = "ok" | "unreachable";

const noAnswer = (kind: string): boolean => kind === "unreachable" || kind === "timeout";

/** The snapshot's voice output: off when TTS is disabled, has no URL, or the last sentence found no voice for her; unreachable when its server missed the last check. */
export function voiceOutputOf(args: {
  enabled: boolean;
  hasUrl: boolean;
  reachable: boolean;
  noVoice: boolean;
}): OutputState["voice"] {
  if (!args.enabled || !args.hasUrl) return "off";
  // A server that is down leaves the voice list empty, so its state is told before the missing voice.
  if (!args.reachable) return "unreachable";
  return args.noVoice ? "off" : "on";
}

export function createTtsReach(deps: {
  refreshVoiceList: () => Promise<VoiceListOutcome>;
  checkTtsServer: () => Promise<ServerCheck | null>;
}): {
  /** Resolves whether a voice is ready, fetching the voice list once more when a TTS URL is set. */
  ensureSpeaker(isReady: () => boolean, hasUrl: () => boolean): Promise<boolean>;
  /** Drops a settled failed voice list retry; a retry in flight stays with its callers. */
  clear(): void;
  report(reach: TtsReach): void;
  /** Reports a synth failure; true when it is the voice's failure, not a server that did not answer. */
  synthFailed(error: unknown): boolean;
  /** Checks the server again; resolves whether it answered. */
  reconnect(): Promise<boolean>;
  /** False while the last reported reach was unreachable. */
  isReachable(): boolean;
  /** True while the last sentence that looked for her voice found none. */
  isVoiceMissing(): boolean;
  onReach(cb: (reach: TtsReach) => void): () => void;
} {
  let reachable = true;
  let voiceMissing = false;
  const listeners = new Set<(reach: TtsReach) => void>();
  const report = (reach: TtsReach): void => {
    reachable = reach === "ok";
    for (const cb of [...listeners]) cb(reach);
  };
  let retry: Promise<VoiceListOutcome> | undefined;
  // The retry settled with a failure, kept until the next utterance starts.
  let kept = false;
  function listRetry(): Promise<VoiceListOutcome> {
    if (retry) return retry;
    const pending = deps.refreshVoiceList().then((outcome) => {
      if (retry === pending) {
        // skipped: a newer refresh took the answer, so the next caller asks again.
        if (outcome.kind === "ok" || outcome.kind === "skipped") retry = undefined;
        else kept = true;
      }
      if (outcome.kind === "ok") report("ok");
      else if (noAnswer(outcome.kind)) report("unreachable");
      return outcome;
    });
    retry = pending;
    kept = false;
    return pending;
  }
  return {
    async ensureSpeaker(isReady, hasUrl) {
      if (isReady()) {
        voiceMissing = false;
        return true;
      }
      if (!hasUrl()) return false;
      await listRetry();
      voiceMissing = !isReady();
      return !voiceMissing;
    },
    clear() {
      if (!kept) return;
      retry = undefined;
      kept = false;
    },
    report,
    synthFailed(error) {
      if (!(error instanceof TtsUnreachableError)) return true;
      report("unreachable");
      return false;
    },
    async reconnect() {
      // A retry in flight is the check; a second request would supersede it.
      const result = retry && !kept ? await retry : await deps.checkTtsServer();
      const reached = !(result && noAnswer(result.kind));
      report(reached ? "ok" : "unreachable");
      return reached;
    },
    isReachable: () => reachable,
    isVoiceMissing: () => voiceMissing,
    onReach(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
}
