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
  isInTurnReactionFree(): boolean;
  canClaimBody(): boolean;
}

export function createCharacterAvailability(_signals: AvailabilitySignals): CharacterAvailability {
  return {
    isFree: () => false,
    isConversationFree: () => false,
    isInTurnReactionFree: () => false,
    canClaimBody: () => false,
  };
}
