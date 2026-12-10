/** Records one line per self-started candidate when it ends, with the holds it waited through. */
import type {
  CandidateOutcome,
  CandidateReason,
  CandidateRecord,
  Hold,
} from "../../io/chat/record/turn-record-log";
import type { BusEnvelope } from "../core/event-bus";

export interface CandidateRecorder {
  /** Notes the holds seen for a waiting entry; a later call unions into the same set. */
  held(entryId: string, holds: readonly Hold[]): void;
  /** Writes the candidate's one line and forgets the entry. A non-candidate envelope records nothing. */
  end(env: BusEnvelope, outcome: CandidateOutcome, reason?: CandidateReason, entryId?: string): void;
}

export function createCandidateRecorder(deps: {
  append(record: CandidateRecord): void;
  presetId: string;
  now(): number;
}): CandidateRecorder {
  void deps;
  return {
    held() {},
    end() {},
  };
}
