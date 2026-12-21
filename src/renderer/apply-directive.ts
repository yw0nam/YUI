/**
 * apply-directive — pure routing for Renderer.applyDirective.
 *
 * Routes a ControlEnvelope's emotion + motion channels into the showFace / playMotion
 * sinks. NO three.js, NO VRM — pure dispatch so it is unit-testable with spies.
 *
 * Render rules:
 *  - emotion present and not null → showFace, whose lease the caller gives back.
 *  - emotion absent or null → hold previous: no showFace call, and the result is null.
 *  - motion present → registry lookup + play; null → idle; ABSENT → hold: no playMotion call.
 *
 * Out of scope for this layer (other tracks own them):
 * speech_text and voice (a TTS voice direction routed via the cue channel, not a render channel).
 */

import type { ControlEnvelope, EmotionSignal, MotionSignal, ReactionMarkId } from "../contract";
import type { FaceLease } from "./expression/face-leases";

/** Render sinks the directive is routed into (Renderer.showFace / Renderer.playMotion / Renderer.showReactionMark). */
interface DirectiveSinks {
  showFace(emotion: EmotionSignal): FaceLease;
  playMotion(motion: MotionSignal | null): void;
  showReactionMark?(mark: ReactionMarkId): void;
}

/**
 * Route the render channels of a ControlEnvelope into the given sinks.
 *
 * - Emotion: forward only when the key is present and not null; a held or null emotion takes
 *   no lease. Any signal (including unregistered ids) is forwarded verbatim — the
 *   EmotionResolver owns fallback, not this routing layer.
 * - Motion: forward when present; an explicit null returns her to idle, an absent motion leaves
 *   the current one playing.
 */
export function routeDirective(env: ControlEnvelope, sinks: DirectiveSinks): FaceLease | null {
  const face = "emotion" in env && env.emotion != null ? sinks.showFace(env.emotion) : null;

  if (env.motion !== undefined) sinks.playMotion(env.motion);
  if (env.mark !== undefined) sinks.showReactionMark?.(env.mark);

  return face;
}
