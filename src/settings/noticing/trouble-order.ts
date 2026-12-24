/** Which blocking trouble comes first: agent connection, then record, then window titles. */

export type BlockedTroubleKind = "agent" | "record" | "titles";

export function firstBlockedTrouble(input: {
  agentConnected: boolean;
  recordOn: boolean;
  titlesReadable: boolean;
}): BlockedTroubleKind | null {
  if (!input.agentConnected) return "agent";
  if (!input.recordOn) return "record";
  if (!input.titlesReadable) return "titles";
  return null;
}
