/**
 * render-turn — plays a backend turn that arrived as `render` and `speech` frames on the WebSocket client.
 *
 * The backend pushed it rather than answering a stream, so each frame arrives whole and each
 * segment renders in order. A segment's cues merge into one, because the cue channel carries a
 * single pending cue: a later cue overrides the same field, an empty one overrides nothing.
 *
 * A frame never cuts the speech already playing — it queues behind it, and the pipeline plays the
 * queue in order. Speech stops on what the user does, so a frame of a turn the user stopped is
 * dropped whole: nothing spoken, nothing rendered, nothing recorded.
 *
 * Where the cue goes depends on the segment. With speech it rides the TTS pipeline, which applies it
 * as the audio starts. Without speech there is no audio to wait for and the pipeline would hold it
 * forever, so it goes out as a silent cue, which renders once no thinking motion holds the body.
 * A silent segment waits for the speech queued before it whenever speech is still owed, whether
 * this frame queued it or an earlier one did, so it doesn't override the expression of audio still
 * playing. A trailing cue therefore lands after its own frame's speech, and a leading one after the
 * speech an earlier frame queued, however the sentences' synthesis finishes.
 * Firing ≠ judgment holds here too: a silent segment still renders its expression and motion.
 *
 * `speech` frames carry a reply sentence by sentence while the backend still writes it. They open
 * one utterance that the turn's next `render` closes, so the reply plays and lands in the transcript
 * as one. A cut leaves that utterance to the interruption that made it, since `end()` would clear
 * the barge-in mute.
 *
 * A frame marked `[TIME_SENSITIVE]` is a reminder the user asked for. A marked render under a turn the
 * client opened is a line of its own, no part of that turn's reply. What arrives while she is away
 * waits here, and plays as one line on her return.
 */

import { isObject } from "../../config/validators/shared";
import {
  BACKEND_EVENT_NAME,
  BACKEND_TIME_SENSITIVE_EVENT_NAME,
  type ExpressArgs,
} from "../../contract";
import type { ChatHistoryEntry } from "../../io/chat/conversation/chat-history-store";
import { buildRenderRecord, type RenderRecord } from "../../io/chat/record/turn-record-log";
import { isSilenceToken } from "../../io/chat/stream/silence-token";
import { takeTimeSensitive } from "../../io/chat/stream/time-sensitive-token";
import type {
  RenderFrame,
  RenderSegment,
  SpeechFrame,
} from "../../io/chat/websocket/websocket-frames";
import { carryEmotion } from "../../io/voice/tts/tts-pipeline";
import { createLogger, type Logger } from "../../logger";
import { PRE_SPEECH_TIMEOUT_MS } from "../backend/idle-watchdog";
import type { TurnOutput } from "./turn-output";
import type { WebSocketTurns } from "./websocket-turn";

const baseLog = createLogger("render-turn");

const WAITING_LIMIT = 5;

export interface RenderTurnDeps {
  turnOutput: TurnOutput;
  /** Which WebSocket turns the user stopped or held — a frame of one of them never plays. */
  webSocketTurns: Pick<WebSocketTurns, "admit" | "rendered" | "cutCount" | "identity" | "ended">;
  /** Conversation transcript — the reply half of a WebSocket turn lands here. */
  appendTranscript?: (entry: ChatHistoryEntry) => void;
  /** The preset a turn's reply was addressed to, when its turn called address_character. */
  addressedTo?: (turnId: string) => string | undefined;
  /** Per-turn signal records — the reply's landing fills what the turn said. */
  signalHistory?: { setSaid(turnId: string, text: string): void };
  appendTurnRecord?: (record: RenderRecord) => void;
  /** Speech-gate sink — a frame of the turn spoke text, independent of TTS. */
  reportSpokeText?: (turnId: string, spoke: boolean) => void;
  logger?: Logger;
}

export interface RenderTurn {
  /**
   * True when it played as its turn's reply. False when none of it played: its turn was stopped, held, or waits.
   * Undefined for a reminder under a turn the client opened, whose own reply is still to come.
   */
  render(frame: RenderFrame): boolean | undefined;
  /** Plays a frame into its turn's open utterance, opening one when none is. */
  stream(frame: SpeechFrame): void;
  /** Plays everything that waited while she was away as one line. */
  releaseWaiting(): void;
  /** Ends the open utterance; with a turn named, only that turn's, and what waits of it is whole. */
  close(turnId?: string): void;
  /** Forgets the open utterance of a cut turn; the interruption owns its playback. */
  drop(turnId: string): void;
  dispose(): void;
}

/** One segment's cues as a single cue. Later values win; an empty value never overrides. */
function mergeCues(cues: readonly ExpressArgs[]): ExpressArgs {
  const merged: ExpressArgs = {};
  for (const cue of cues) {
    carryEmotion(merged, cue);
    if (cue.motion_id) merged.motion_id = cue.motion_id;
    // The voice is whole; the id requirement is the WebSocket client's own, since a request cue skips this merge.
    if (isObject(cue.voice) && typeof cue.voice_spec_id === "string") {
      merged.voice = cue.voice;
      merged.voice_spec_id = cue.voice_spec_id;
    }
  }
  return merged;
}

export function createRenderTurn(deps: RenderTurnDeps): RenderTurn {
  const log = deps.logger ?? baseLog;
  /** The turn whose `speech` frames opened the utterance still waiting to be closed. */
  let open: {
    turnId: string;
    said: string[];
    /** Its first frame was marked: the mark covers the rest of it. */
    timeSensitive: boolean;
    timer?: ReturnType<typeof setTimeout>;
  } | null = null;

  /** The turns that wait for her return, oldest first; `ended` once the backend closed the turn. */
  const waiting = new Map<string, { segments: RenderSegment[]; ended: boolean }>();

  const isClientTurn = (turnId: string): boolean =>
    deps.webSocketTurns.identity(turnId).event_name !== BACKEND_EVENT_NAME;

  function wait(turnId: string, segments: readonly RenderSegment[]): void {
    const kept = waiting.get(turnId) ?? { segments: [], ended: false };
    kept.segments.push(...segments);
    waiting.set(turnId, kept);
    if (waiting.size <= WAITING_LIMIT) return;
    const [oldest] = waiting.keys();
    waiting.delete(oldest);
    log.info("reminder_dropped", { turn_id: oldest });
  }

  function appendTranscript(turnId: string, said: readonly string[], isReply = true): void {
    if (said.length === 0) return;
    try {
      const to = isReply ? deps.addressedTo?.(turnId) : undefined;
      deps.appendTranscript?.({
        role: "assistant",
        text: said.join(" "),
        ts: Date.now(),
        turn_id: turnId,
        ...(to ? { to } : {}),
      });
      if (isReply) deps.signalHistory?.setSaid(turnId, said.join(" "));
    } catch (err) {
      log.debug("transcript_append_failed", { error: String(err) });
    }
  }

  /** Takes the open utterance out with its wait stopped, and returns what it said. */
  function takeOpen(): string[] {
    if (open === null) return [];
    clearTimeout(open.timer);
    const { said } = open;
    open = null;
    return said;
  }

  /** Accepts a frame of the turn and plays its segments in order, leaving the utterance open. */
  function play(
    turnId: string,
    segments: readonly RenderSegment[],
    { timeSensitive, isReply }: { timeSensitive: boolean; isReply: boolean },
  ): { spokeText: boolean; said: string[]; queuedBehind: boolean } {
    const queuedBehind = deps.turnOutput.hasOutstandingSpeech();
    // A barge-in mute outlives the turn it cut, so an accepted frame is what ends the window.
    deps.turnOutput.releaseMute();
    if (isReply) deps.webSocketTurns.rendered(turnId);
    const isMarked = timeSensitive || (open?.turnId === turnId && open.timeSensitive);
    const identity = isMarked
      ? { turn_id: turnId, event_name: BACKEND_TIME_SENSITIVE_EVENT_NAME }
      : deps.webSocketTurns.identity(turnId);

    let spokeText = false;
    const said: string[] = [];
    for (const segment of segments) {
      const cue = mergeCues(segment.cues ?? []);
      const speech = segment.speech ?? "";
      const speaks = Boolean(speech.trim()) && !isSilenceToken(speech);

      if (speaks) {
        if (Object.keys(cue).length > 0) deps.turnOutput.cueWithSpeech(cue);
        // The newline is a sentence boundary to the segmenter, so a segment that ends without a
        // terminator still closes here instead of running into the next segment and its cue.
        deps.turnOutput.delta(`${speech}\n`, identity);
        said.push(speech.trim());
        spokeText = true;
        continue;
      }
      if (!cue.emotion_id && !cue.motion_id) continue;
      const applyCue = (): void => {
        try {
          deps.turnOutput.silentCue(cue);
        } catch (err) {
          // The renderer owns its own fallback; a failed cue must not cost the rest of the render.
          log.error("silent_cue.render_error", { error: String(err) });
        }
      };
      // Speech is still queued on the pipeline — wait for the speech queued so far so this cue
      // does not override the expression of audio that is still playing.
      if (spokeText || queuedBehind) {
        deps.turnOutput.onQueueDrained(applyCue);
      } else {
        applyCue();
      }
    }
    // Only a frame that spoke reports: a later silent frame of the same turn leaves it standing.
    if (spokeText && isReply) deps.reportSpokeText?.(turnId, true);
    return { spokeText, said, queuedBehind };
  }

  function close(turnId?: string): void {
    const kept = turnId === undefined ? undefined : waiting.get(turnId);
    if (kept) kept.ended = true;
    if (open === null || (turnId !== undefined && open.turnId !== turnId)) return;
    const closedTurnId = open.turnId;
    const said = takeOpen();
    deps.turnOutput.end();
    appendTranscript(closedTurnId, said);
  }

  /** Plays segments into the turn's open utterance, opening one when none is. */
  function playOpen(
    turnId: string,
    segments: readonly RenderSegment[],
    timeSensitive: boolean,
  ): void {
    const { said } = play(turnId, segments, { timeSensitive, isReply: true });
    if (open === null) open = { turnId, said: [], timeSensitive };
    open.said.push(...said);
    clearTimeout(open.timer);
    open.timer = setTimeout(() => close(turnId), PRE_SPEECH_TIMEOUT_MS);
  }

  /** Plays a whole frame, closing the open utterance it completes. */
  function playRender(
    frame: { turn_id: string; source: string; segments: readonly RenderSegment[] },
    kind: { timeSensitive: boolean; isReply: boolean },
  ): void {
    const { segments } = frame;
    if (open !== null && (open.turnId !== frame.turn_id || !kind.isReply)) close();
    const { spokeText, said, queuedBehind } = play(frame.turn_id, segments, kind);
    const streamed = open !== null;
    const heard = [...takeOpen(), ...said];
    if (spokeText || streamed) deps.turnOutput.end();

    log.info("render", {
      source: frame.source,
      turn_id: frame.turn_id,
      segments: segments.length,
      spoke_text: spokeText,
      queued_behind: queuedBehind,
    });

    appendTranscript(frame.turn_id, heard, kind.isReply);

    try {
      deps.appendTurnRecord?.(
        buildRenderRecord({
          ts: Date.now(),
          source: frame.source,
          turn_id: frame.turn_id,
          segments: segments.length,
          spoke_text: spokeText,
          queued_behind: queuedBehind,
        }),
      );
    } catch (err) {
      log.debug("turn_record_append_failed", { error: String(err) });
    }
  }

  return {
    render(frame) {
      const { segments, timeSensitive } = takeTimeSensitive(frame.segments ?? []);
      const isReply = !timeSensitive || !isClientTurn(frame.turn_id);
      const admission = deps.webSocketTurns.admit(frame.turn_id, timeSensitive);
      if (admission === "cut") {
        log.info("render", {
          source: frame.source,
          turn_id: frame.turn_id,
          segments: segments.length,
          dropped: "cut_turn",
          stopped_count: deps.webSocketTurns.cutCount(),
        });
        return false;
      }
      if (admission === "held") {
        log.info("render", {
          source: frame.source,
          turn_id: frame.turn_id,
          segments: segments.length,
          dropped: "held",
        });
        return false;
      }
      if (admission === "waits") {
        wait(frame.turn_id, segments);
        log.info("render", {
          source: frame.source,
          turn_id: frame.turn_id,
          segments: segments.length,
          waits: true,
        });
        return isReply ? false : undefined;
      }
      playRender({ ...frame, segments }, { timeSensitive, isReply });
      return isReply ? true : undefined;
    },

    releaseWaiting() {
      const kept = [...waiting];
      const newest = kept.at(-1);
      if (!newest) return;
      waiting.clear();
      const [turnId, { ended }] = newest;
      const isReply = !isClientTurn(turnId);
      const segments = kept.flatMap(([, turn]) => turn.segments);
      // The rest of a turn still running joins this line; its render or its end closes it.
      if (isReply && !ended) {
        close();
        playOpen(turnId, segments, true);
        return;
      }
      playRender(
        { turn_id: turnId, source: "waiting", segments },
        { timeSensitive: true, isReply },
      );
      // Its turn_end came while it waited, so nothing else takes it out of the live turns.
      if (isReply) deps.webSocketTurns.ended(turnId);
    },

    stream(frame) {
      const turnId = frame.turn_id;
      const { segments, timeSensitive } = takeTimeSensitive(frame.segments ?? []);
      // Sentences under a turn the client opened are that turn's reply, so its cut still drops them.
      const admission = deps.webSocketTurns.admit(turnId, timeSensitive && !isClientTurn(turnId));
      if (admission === "cut") {
        log.info("websocket.speech", {
          turn_id: turnId,
          segments: segments.length,
          dropped: "cut_turn",
          stopped_count: deps.webSocketTurns.cutCount(),
        });
        return;
      }
      if (admission === "held") {
        log.info("websocket.speech", {
          turn_id: turnId,
          segments: segments.length,
          dropped: "held",
        });
        return;
      }
      if (admission === "waits") {
        wait(turnId, segments);
        log.info("websocket.speech", { turn_id: turnId, segments: segments.length, waits: true });
        return;
      }
      if (open !== null && open.turnId !== turnId) close();
      playOpen(turnId, segments, timeSensitive);
      log.info("websocket.speech", { turn_id: turnId, segments: segments.length });
    },

    close,

    drop(turnId) {
      if (open?.turnId !== turnId) return;
      appendTranscript(turnId, takeOpen());
    },

    dispose() {
      if (open !== null) clearTimeout(open.timer);
    },
  };
}
