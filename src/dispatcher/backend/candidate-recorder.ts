/** Records one line per self-started candidate when it ends, with the holds it waited through. */
import {
  buildCandidateRecord,
  type CandidateOutcome,
  type CandidateReason,
  type CandidateRecord,
  type Hold,
} from "../../io/chat/record/turn-record-log";
import { createLogger } from "../../logger";
import { isCandidate } from "../core/classify";
import type { BusEnvelope } from "../core/event-bus";
import { kindOf, labelOf, waitedItemOf } from "./context-builder";

const log = createLogger("candidate-recorder");

const MAX_LABEL = 80;

export interface CandidateRecorder {
  /** Notes the holds seen for a waiting entry; a later call unions into the same set. */
  held(entryId: string, holds: readonly Hold[]): void;
  /** Writes the candidate's one line and forgets the entry. A non-candidate envelope records nothing. */
  end(
    env: BusEnvelope,
    outcome: CandidateOutcome,
    reason?: CandidateReason,
    entryId?: string,
  ): void;
}

export function createCandidateRecorder(deps: {
  append(record: CandidateRecord): void;
  presetId: string;
  now(): number;
}): CandidateRecorder {
  const holdsByEntry = new Map<string, Hold[]>();

  function held(entryId: string, holds: readonly Hold[]): void {
    const seen = holdsByEntry.get(entryId) ?? [];
    for (const hold of holds) {
      if (!seen.includes(hold)) seen.push(hold);
    }
    holdsByEntry.set(entryId, seen);
  }

  function end(
    env: BusEnvelope,
    outcome: CandidateOutcome,
    reason?: CandidateReason,
    entryId?: string,
  ): void {
    if (!isCandidate(env)) return;
    const holds = entryId === undefined ? [] : (holdsByEntry.get(entryId) ?? []);
    if (entryId !== undefined) holdsByEntry.delete(entryId);
    const item = waitedItemOf(env);
    const label = labelOf(item);
    const cut = label ? Array.from(label).slice(0, MAX_LABEL).join("") : undefined;
    const dueAt = typeof env.payload?.due_at === "number" ? env.payload.due_at : env.ts;
    const record = buildCandidateRecord({
      ts: deps.now(),
      preset_id: deps.presetId,
      event_name: env.event_name,
      kind: kindOf(item),
      ...(cut === undefined ? {} : { label: cut }),
      due_at: dueAt,
      holds: [...holds],
      outcome,
      ...(reason === undefined ? {} : { reason }),
    });
    try {
      deps.append(record);
    } catch (err) {
      log.debug("candidate_record_append_failed", { error: String(err) });
    }
  }

  return { held, end };
}
