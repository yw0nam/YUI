/** Page-side state for filler Try: one request at a time, UUID per press, last note, and held-face stop. */

import type { FillerTier } from "../../../../../config/validators/filler";
import type { EmotionId } from "../../../../../contract";
import type {
  FillerPreview,
  FillerPreviewEnded,
  FillerPreviewReceived,
  FillerPreviewStop,
} from "../../../../../io/bridge/settings-bridge";
import type { VoiceOutput } from "../../../../../settings/voice/output/voice-output";

export interface FillerTryPort {
  send(request: FillerPreview): void;
  stop(stop: FillerPreviewStop): void;
  onReceived(cb: (received: FillerPreviewReceived) => void): () => void;
  onEnded(cb: (ended: FillerPreviewEnded) => void): () => void;
}

/** How long Try waits for her window's receipt before freeing the button. */
const RECEIPT_TIMEOUT_MS = 2000;

export type FillerTryNote =
  | "voice_off"
  | "no_voice"
  | "unreachable"
  | "failed"
  | "plain"
  | "busy"
  | "away"
  | "no_answer";

export interface FillerTrySnapshot {
  speakingKind: FillerTier | null;
  note: { kind: FillerTier; kindNote: FillerTryNote } | null;
}

export interface FillerTryController {
  get(): FillerTrySnapshot;
  subscribe(cb: () => void): () => void;
  tryKind(
    kind: FillerTier,
    text: string,
    emotion: EmotionId | null,
    opts?: { reconnect?: true },
  ): void;
  turnOnVoiceAndTry(kind: FillerTier, text: string, emotion: EmotionId | null): void;
  reconnectAndTry(kind: FillerTier, text: string, emotion: EmotionId | null): void;
  stop(): void;
  dispose(): void;
}

interface ActiveRequest {
  id: string;
  kind: FillerTier;
  voiceOn: boolean;
}

/** Silent and failed answers leave a held face in her window until its timer or Stop clears it. */
function holdsFaceAfterEnd(result: FillerPreviewEnded["result"]): boolean {
  return result === "off" || result === "unreachable" || result === "failed";
}

export function createFillerTry(deps: {
  port?: FillerTryPort;
  voiceOutput?: Pick<VoiceOutput, "get" | "setEnabled">;
}): FillerTryController {
  let disposed = false;
  let active: ActiveRequest | null = null;
  let heldId: string | null = null;
  let receiptTimer: ReturnType<typeof setTimeout> | null = null;
  let note: FillerTrySnapshot["note"] = null;
  let snapshot: FillerTrySnapshot = { speakingKind: null, note: null };
  const listeners = new Set<() => void>();

  function clearReceiptTimer(): void {
    if (receiptTimer === null) return;
    clearTimeout(receiptTimer);
    receiptTimer = null;
  }

  function publish(): void {
    snapshot = { speakingKind: active?.kind ?? null, note };
    for (const cb of [...listeners]) cb();
  }

  function noteFor(req: ActiveRequest, ended: FillerPreviewEnded): FillerTryNote | null {
    switch (ended.result) {
      case "spoken":
        return ended.noVoiceDirection ? "plain" : null;
      case "off":
        return !req.voiceOn || !(deps.voiceOutput?.get().enabled ?? true)
          ? "voice_off"
          : "no_voice";
      case "unreachable":
        return "unreachable";
      case "failed":
        return "failed";
      case "busy":
        return "busy";
      case "away":
        return "away";
      case "cut":
        return null;
    }
  }

  const offReceived = deps.port?.onReceived((received) => {
    if (disposed || active === null || active.id !== received.id) return;
    clearReceiptTimer();
  });

  const offEnded = deps.port?.onEnded((ended) => {
    if (disposed || active === null || active.id !== ended.id) return;
    clearReceiptTimer();
    const req = active;
    active = null;
    heldId = holdsFaceAfterEnd(ended.result) ? req.id : null;
    const kindNote = noteFor(req, ended);
    note = kindNote ? { kind: req.kind, kindNote } : null;
    publish();
  });

  function stop(): void {
    clearReceiptTimer();
    const id = active?.id ?? heldId;
    if (id === null) return;
    const wasActive = active !== null;
    active = null;
    heldId = null;
    if (wasActive) publish();
    deps.port?.stop({ id });
  }

  function tryKind(
    kind: FillerTier,
    text: string,
    emotion: EmotionId | null,
    opts?: { reconnect?: true },
  ): void {
    if (disposed || !text) return;
    if (active?.kind === kind && !opts?.reconnect) {
      stop();
      return;
    }
    const id = crypto.randomUUID();
    const voiceOn = deps.voiceOutput ? deps.voiceOutput.get().enabled : true;
    clearReceiptTimer();
    active = { id, kind, voiceOn };
    heldId = null;
    note = null;
    if (deps.port) {
      receiptTimer = setTimeout(() => {
        receiptTimer = null;
        if (disposed || active === null || active.id !== id) return;
        active = null;
        note = { kind, kindNote: "no_answer" };
        publish();
        deps.port?.stop({ id });
      }, RECEIPT_TIMEOUT_MS);
    }
    publish();
    deps.port?.send({
      id,
      text,
      emotion,
      voiceOn,
      ...(opts?.reconnect ? { reconnect: true as const } : {}),
    });
  }

  return {
    get: () => snapshot,
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    tryKind,
    turnOnVoiceAndTry(kind, text, emotion) {
      deps.voiceOutput?.setEnabled(true);
      tryKind(kind, text, emotion);
    },
    reconnectAndTry(kind, text, emotion) {
      tryKind(kind, text, emotion, { reconnect: true });
    },
    stop,
    dispose() {
      if (disposed) return;
      stop();
      disposed = true;
      offReceived?.();
      offEnded?.();
      listeners.clear();
    },
  };
}
