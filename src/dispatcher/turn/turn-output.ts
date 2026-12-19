/** Speech lifecycle port between the backend caller and the voice pipeline. */
import type { ExpressArgs, ToolStatus, UtteranceIdentity } from "../../contract";

/**
 * Speech lifecycle port between the backend caller and the voice pipeline.
 *
 * - `interrupt()` fires once on call entry, before any other member.
 * - `waitingStart`/`waitingEnd` cover every real backend reply wait from call entry until the
 *   first output or turn exit, driving the waiting attention phase and the resting thinking
 *   face regardless of filler or instant reply.
 * - `hasFiller()` is queried on entry; `thinkingStart` only follows when it is true and the turn
 *   is not an instant reply, running the filler bridge (filler lines, motion hold and thinking
 *   body motion) alone.
 * - `waitingStart`/`waitingEnd` and `thinkingStart`/`thinkingEnd` carry the same turn id, so an
 *   overtaken turn's late end is ignored by the implementation.
 * - `waitingEnd` and `thinkingEnd` fire at most once per turn, on every exit path.
 * - `delta(text, identity)` streams speech; the first one ends thinking.
 * - `end()` closes a streamed utterance; `speak(text, identity)` is the whole-utterance fallback for a
 *   delta-less backend. Exactly one of the two per successful speaking turn — never both.
 * - `abort()` replaces `end()` when the stream died after at least one `delta`. Only the streaming
 *   chat modes abort; WebSocket closes every utterance with `end()`.
 * - `cue(args)` carries per-beat express cues while streaming; on the completed-only path it
 *   carries `voice` alone, because `applyDirective` already rendered emotion/motion.
 * - `cueWithSpeech(args)` carries a cue whose sentence is submitted in the same stretch of work,
 *   so the cue is consumed by that sentence and never waits on a thinking turn's motion hold.
 * - `silentCue(args)` carries a cue with no speech of its own: it renders as soon as nothing
 *   holds the motion, and waits out a running thinking motion otherwise.
 * - `toolStatus(turnId, state, toolId?)` carries each streamed tool_status event, independent of
 *   the UI chip sink — like `thinkingStart`/`thinkingEnd`, `turnId` ties it to the turn it came
 *   from, so a superseded turn's late event is ignored rather than reaching whichever turn is
 *   thinking now.
 * - `activity(turnId)` carries non-tool progress (an express cue) — same turn-id-gated rule.
 * - `releaseMute()` ends a barge-in mute window; a reply accepted afterwards is spoken again.
 * - `hasOutstandingSpeech()` answers whether she is still speaking: audio owed, speech the
 *   backend started on its own included, or a live break-off.
 * - `onQueueDrained(callback)` registers a one-shot callback for the end of the speech queued so
 *   far, the open utterance included — the seam a caller uses to sequence its own work behind it.
 *   Speech queued after the registration does not hold it back.
 */
export interface TurnOutput {
  interrupt(): void;
  hasFiller(): boolean;
  /** Starts the reply wait's waiting attention and resting thinking face; every real call. */
  waitingStart(turnId: number): void;
  /** Ends the reply wait at the first output or turn exit. */
  waitingEnd(turnId: number): void;
  /** Starts the filler bridge; only when `hasFiller()` and not an instant reply. */
  thinkingStart(turnId: number): void;
  thinkingEnd(turnId: number): void;
  delta(text: string, identity: UtteranceIdentity): void;
  speak(text: string, identity: UtteranceIdentity): void;
  end(): void;
  abort(): void;
  cue(args: ExpressArgs): void;
  cueWithSpeech(args: ExpressArgs): void;
  silentCue(args: ExpressArgs): void;
  toolStatus(turnId: number, state: ToolStatus["state"], toolId?: string): void;
  activity(turnId: number): void;
  releaseMute(): void;
  hasOutstandingSpeech(): boolean;
  onQueueDrained(callback: () => void): void;
}
