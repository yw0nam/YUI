/** The readiness meanings every staging reads before it starts. */

import type { Posture } from "../../contract";

export interface AvailabilitySignals {
  away(): boolean;
  executorBusy(): boolean;
  locomotionHeld(): boolean;
  pipelineBusy(): boolean;
  outstandingSpeech(): boolean;
  posture(): Posture["state"];
  perched(): boolean;
  peeking(): boolean;
  /** An ambient clip plays and is no settings preview (`transient`): no other motion holds the body. */
  ambientMotion(): boolean;
}

export interface CharacterAvailability {
  isFree(): boolean;
  isConversationFree(): boolean;
  /** Her body is free, her speech aside. */
  isInTurnBodyFree(): boolean;
  isInTurnReactionFree(): boolean;
  canClaimBody(): boolean;
  /** Standing on her feet: not perched, seated, peeking, climbing, walking or dragged. */
  isStanding(): boolean;
  /** Standing on her feet with her body free, her speech aside. */
  isStandingFree(): boolean;
  /** Standing free with only an ambient motion playing, so a new one cuts nothing. */
  canStartMotion(): boolean;
}

export function createCharacterAvailability(signals: AvailabilitySignals): CharacterAvailability {
  const bodyFree = (): boolean =>
    !signals.away() && !signals.executorBusy() && !signals.locomotionHeld();
  const standing = (): boolean =>
    signals.posture() === "standing" && !signals.perched() && !signals.peeking();
  const isStandingFree = (): boolean => standing() && bodyFree();
  return {
    isFree: () => bodyFree() && !signals.pipelineBusy() && !signals.outstandingSpeech(),
    isConversationFree: () => !signals.pipelineBusy() && !signals.outstandingSpeech(),
    isInTurnBodyFree: bodyFree,
    isInTurnReactionFree: () => bodyFree() && !signals.outstandingSpeech(),
    canClaimBody: () => !signals.away() && !signals.executorBusy(),
    isStanding: standing,
    isStandingFree,
    canStartMotion: () => isStandingFree() && signals.ambientMotion(),
  };
}
