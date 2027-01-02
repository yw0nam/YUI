/** Settles a finished reply: renders its directive, routes its cue, applies the speech gate, and reports whether it spoke. */
import type { ControlEnvelope } from "../../contract";
import { isSilenceToken } from "../../io/chat/stream/silence-token";
import type { Logger } from "../../logger";
import type { Renderer } from "../../renderer";
import type { WebSocketCallDeps } from "./websocket-call";

/** The subset of `createBackendCaller`'s deps that settling a reply reads. */
export interface SettleDeps extends Pick<WebSocketCallDeps, "turnOutput"> {
  /** Speech-gate outcome sink — whether the turn returned speech text, independent of TTS. */
  reportSpokeText?: (turnId: number, spoke: boolean) => void;
  /** render directive sink (applyDirective). */
  renderer: Pick<Renderer, "applyDirective">;
}

export interface SettleArgs {
  /** The turn the reply belongs to. */
  turnId: number;
  envelope: ControlEnvelope;
  /** Post-flush value. */
  streamedAny: boolean;
  cueStreamed: boolean;
  /** Read only when the `empty_speech` log fields are built. */
  getEventName: () => string;
}

export interface ReplySettler {
  /** Runs the settle effects in order and returns whether the turn spoke text. */
  settle(args: SettleArgs): boolean;
}

export function createReplySettler(deps: SettleDeps, log: Logger): ReplySettler {
  function settle(args: SettleArgs): boolean {
    const { envelope, streamedAny, cueStreamed } = args;

    // The TTS pipeline owns streamed cues only when speech also streamed; otherwise (including a silent turn with a cue) the envelope applies here.
    const pipelineOwnsCues = cueStreamed && streamedAny;
    const carriesChannel = "emotion" in envelope || "motion" in envelope;
    if (pipelineOwnsCues || !carriesChannel) {
      log.debug("dispatch_to_renderer", {
        owner: pipelineOwnsCues ? "pipeline" : "none",
        emotion: envelope.emotion ?? null,
        motion: envelope.motion ?? null,
      });
    } else {
      try {
        deps.renderer.applyDirective(envelope)?.releaseAfterHold();
        log.debug("dispatch_to_renderer", {
          owner: "completed",
          emotion: envelope.emotion ?? null,
          motion: envelope.motion ?? null,
        });
      } catch (err) {
        // Renderer error → ambient fallback is renderer's responsibility, dispatcher continues.
        log.error("dispatch_to_renderer.error", { error: String(err) });
      }
    }

    // Completed path only: no per-beat cue carried the voice, so route it through the same cue
    // channel here — emotion_id/motion_id omitted, applyDirective above already rendered them
    // and re-sending would double-apply.
    if (!streamedAny && envelope.voice != null) {
      deps.turnOutput?.cue({ voice: envelope.voice });
    }

    // Blank speech_text or a bare [SILENT] token means silence, not a failure, with no separate flag.
    const silentToken = isSilenceToken(envelope.speech_text);
    if (streamedAny) {
      // Streaming path: delta already drove speech, only signal end (don't call speak).
      deps.turnOutput?.end();
      log.debug("speech", { text: envelope.speech_text });
    } else if (envelope.speech_text?.trim() && !silentToken) {
      // Legacy fallback: backend that only provides completed without delta.
      deps.turnOutput?.speak(envelope.speech_text, {
        turn_id: String(args.turnId),
        event_name: args.getEventName(),
      });
      log.debug("speech", { text: envelope.speech_text });
    } else {
      log.info("empty_speech", { trigger: args.getEventName() });
    }
    const spokeText = streamedAny || (Boolean(envelope.speech_text?.trim()) && !silentToken);
    deps.reportSpokeText?.(args.turnId, spokeText);
    return spokeText;
  }

  return { settle };
}
