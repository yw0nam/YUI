/** Says one settings Try line in her window, or says why nothing sounded. */

import type { CharacterAvailability } from "../../../ambient/availability/character-availability";
import type { EmotionId, OutputState } from "../../../contract";
import type { FillerPreview, FillerPreviewEnded } from "../../../io/bridge/settings-bridge";
import type { SpeechPlayback } from "../../../io/voice/tts/speech-playback";
import type { FaceLease, Renderer } from "../../../renderer";
import type { VoiceOutput } from "../../../settings/voice/output/voice-output";

/** How long a Try waits for this window's voice switch to catch up with the request. */
const VOICE_SETTING_WAIT_MS = 1000;

export interface FillerPreviewDeps {
  speech: Pick<SpeechPlayback, "sayLine">;
  voice: {
    voiceForEmotion(emotion: EmotionId): Record<string, unknown> | undefined;
    voiceStatus(): OutputState["voice"];
    reconnectTts(): Promise<boolean>;
  };
  /** Whether her voice is on now: the switch and any Focus holding it off. */
  voiceOutput: Pick<VoiceOutput, "get" | "subscribe">;
  isAway(): boolean;
  availability: Pick<CharacterAvailability, "isConversationFree">;
  renderer: Pick<Renderer, "showFaceIfResting">;
  /** One answer per request. */
  onEnded(ended: FillerPreviewEnded): void;
}

type Line = NonNullable<ReturnType<SpeechPlayback["sayLine"]>>;
type Result = FillerPreviewEnded["result"];

interface Token {
  id: string;
  answered: boolean;
  cancelWait?: () => void;
  line?: Line;
}

export function createFillerPreview(deps: FillerPreviewDeps): {
  request(request: FillerPreview): void;
  stop(id?: string): void;
  dispose(): void;
} {
  let disposed = false;
  let current: Token | null = null;
  // The running line's cancel promise: a new request waits for the line to leave the pipeline first.
  let lastCancel: Promise<void> | null = null;
  // The face a silent or failed Try left for its hold, so stop can give it back early.
  let heldFace: { id: string; lease: FaceLease } | null = null;

  function releaseHeldFace(id?: string): void {
    const held = heldFace;
    if (!held || (id !== undefined && held.id !== id)) return;
    heldFace = null;
    held.lease.release();
  }

  function endToken(token: Token, result: Result, plain = false): void {
    if (token.answered) return;
    token.answered = true;
    token.cancelWait?.();
    token.cancelWait = undefined;
    token.line = undefined;
    if (current === token) current = null;
    deps.onEnded({ id: token.id, result, ...(plain ? { plain: true } : {}) });
  }

  function stop(id?: string): void {
    const token = current;
    if (token !== null && (id === undefined || token.id === id)) {
      const line = token.line;
      token.line = undefined;
      if (line !== undefined) lastCancel = line.cancel();
      endToken(token, "cut");
    }
    releaseHeldFace(id);
  }

  function waitForVoiceSetting(token: Token): Promise<void> {
    return new Promise((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let off: (() => void) | undefined;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        off?.();
        if (token.cancelWait === finish) token.cancelWait = undefined;
        resolve();
      };
      token.cancelWait = finish;
      off = deps.voiceOutput.subscribe(() => {
        if (deps.voiceOutput.get().enabled) finish();
      });
      if (settled) {
        off();
        return;
      }
      timer = setTimeout(finish, VOICE_SETTING_WAIT_MS);
    });
  }

  async function run(request: FillerPreview, token: Token): Promise<void> {
    const live = (): boolean => current === token && !token.answered && !disposed;
    const blocked = (): boolean => {
      if (!live()) return true;
      if (deps.isAway()) {
        endToken(token, "away");
        return true;
      }
      if (!deps.availability.isConversationFree()) {
        endToken(token, "busy");
        return true;
      }
      return false;
    };
    if (request.reconnect) {
      const reached = await deps.voice.reconnectTts();
      if (!live()) return;
      if (!reached) {
        endToken(token, "unreachable");
        return;
      }
    }
    if (request.voiceOn && !deps.voiceOutput.get().enabled) {
      await waitForVoiceSetting(token);
    }
    if (lastCancel !== null) {
      await lastCancel;
      if (!live()) return;
    }
    if (blocked()) return;
    const voiceOff = !deps.voiceOutput.get().enabled;
    const voice =
      request.emotion === null ? undefined : deps.voice.voiceForEmotion(request.emotion);
    const plain = request.emotion !== null && voice === undefined;
    const line = deps.speech.sayLine(request.text, {
      voice,
      face: request.emotion ?? undefined,
      ...(voiceOff ? { written: true } : {}),
    });
    if (line === null) {
      endToken(token, "busy");
      return;
    }
    token.line = line;
    const outcome = await line.done;
    if (!live()) return;
    if (outcome === "cut") {
      endToken(token, "cut");
      return;
    }
    if (outcome === "played") {
      endToken(token, "spoken", plain);
      return;
    }
    const status = deps.voice.voiceStatus();
    const result: Result = voiceOff
      ? "off"
      : status === "unreachable"
        ? "unreachable"
        : status === "off"
          ? "off"
          : "failed";
    if (request.emotion !== null) {
      releaseHeldFace();
      const lease = deps.renderer.showFaceIfResting({ id: request.emotion });
      if (lease !== null) {
        heldFace = { id: request.id, lease };
        lease.releaseAfterHold();
      }
    }
    endToken(token, result);
  }

  return {
    request(request) {
      if (disposed) return;
      stop();
      const token: Token = { id: request.id, answered: false };
      current = token;
      void run(request, token);
    },
    stop,
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
    },
  };
}
