/** The four readiness meanings every staging reads before it starts. */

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
  return {
    isFree: () =>
      !signals.away() &&
      !signals.executorBusy() &&
      !signals.locomotionHeld() &&
      !signals.pipelineBusy() &&
      !signals.outstandingSpeech(),
    isConversationFree: () => !signals.pipelineBusy() && !signals.outstandingSpeech(),
    isInTurnBodyFree: () => false,
    isInTurnReactionFree: () =>
      !signals.away() &&
      !signals.executorBusy() &&
      !signals.locomotionHeld() &&
      !signals.outstandingSpeech(),
    canClaimBody: () => !signals.away() && !signals.executorBusy(),
  };
}
