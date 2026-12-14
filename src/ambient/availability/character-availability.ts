/** The five readiness meanings every staging reads before it starts. */

export interface AvailabilitySignals {
  away(): boolean;
  executorBusy(): boolean;
  locomotionHeld(): boolean;
  pipelineBusy(): boolean;
  outstandingSpeech(): boolean;
}

export interface CharacterAvailability {
  isFree(): boolean;
  isConversationFree(): boolean;
  /** Her body is free, her speech aside. */
  isInTurnBodyFree(): boolean;
  isInTurnReactionFree(): boolean;
  canClaimBody(): boolean;
}

export function createCharacterAvailability(signals: AvailabilitySignals): CharacterAvailability {
  const bodyFree = (): boolean =>
    !signals.away() && !signals.executorBusy() && !signals.locomotionHeld();
  return {
    isFree: () => bodyFree() && !signals.pipelineBusy() && !signals.outstandingSpeech(),
    isConversationFree: () => !signals.pipelineBusy() && !signals.outstandingSpeech(),
    isInTurnBodyFree: bodyFree,
    isInTurnReactionFree: () => bodyFree() && !signals.outstandingSpeech(),
    canClaimBody: () => !signals.away() && !signals.executorBusy(),
  };
}
