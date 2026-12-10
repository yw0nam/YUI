/**
 * Turn-record JSONL — long-horizon speak-rate/suppression analysis source.
 *
 * One JSON line per completed backend turn ("turn"), per push `render` frame ("turn"), and per
 * self-started candidate when it ended ("candidate"). Appended to the day's turns JSONL file via
 * the Rust `append_turn_record` command. Best-effort: outside the Tauri runtime, or on any invoke
 * failure, the line is dropped and logged at debug — this must never break the turn or the fire
 * path that produced the record.
 */

import type { ClientContext } from "../../../contract";
import { createLogger } from "../../../logger";
import { isTauri } from "../../../tauri-env";

const log = createLogger("turn-record-log");

export interface TurnRecord {
  type: "turn";
  ts: number;
  event_name: string;
  trigger_kind: ClientContext["trigger"]["kind"];
  client_context: ClientContext;
  spoke_text: boolean;
}

export type SkipReason = "disabled" | "not_present";

/** A screen candidate refused at the source's own gate, named by the transition it would have been. */
export interface ScreenSkipRecord {
  type: "skip";
  ts: number;
  source: "screen";
  reason: SkipReason;
  transition: "app_switched" | "long_session";
}

/** A fire the dispatcher's global proactive gap held back, named by its event. */
export interface PacerSkipRecord {
  type: "skip";
  ts: number;
  source: "dispatcher";
  reason: "global_gap";
  event_name: string;
}

type SkipRecord = ScreenSkipRecord | PacerSkipRecord;

/** What kept a self-started candidate waiting. */
export type Hold = "dnd" | "gap" | "away" | "cap";

/** How a self-started candidate ended. */
export type CandidateOutcome = "spoken" | "silent" | "expired" | "dropped";

/** Why an expired or dropped candidate ended; spoken and silent carry none. */
export type CandidateReason =
  | "time"
  | "activity"
  | "withdrawn"
  | "waiting_evicted"
  | "bus_overflow"
  | "not_present"
  | "stopped"
  | "guardrail_drop"
  | "degraded_drop"
  | "addressed_cap"
  | "not_configured"
  | "parse_error"
  | "network_drop"
  | "network_stall"
  | "http_4xx_drop"
  | "skill_too_large";

/** One self-started candidate's ending, so the backend can read why she did or did not speak. */
export interface CandidateRecord {
  type: "candidate";
  ts: number;
  preset_id: string;
  event_name: string;
  kind: string;
  label?: string;
  due_at: number;
  holds: Hold[];
  outcome: CandidateOutcome;
  reason?: CandidateReason;
}

/** A backend turn that arrived as a push `render` frame — the client fired no trigger for it. */
export interface RenderRecord {
  type: "turn";
  ts: number;
  event_name: "push.render";
  trigger_kind: "push";
  source: string;
  turn_id: string;
  segments: number;
  spoke_text: boolean;
  /** Speech was still owed when the frame arrived, so it played behind what was already queued. */
  queued_behind: boolean;
}

export function buildTurnRecord(fields: Omit<TurnRecord, "type">): TurnRecord {
  return { type: "turn", ...fields };
}

export function buildRenderRecord(
  fields: Omit<RenderRecord, "type" | "event_name" | "trigger_kind">,
): RenderRecord {
  return { type: "turn", event_name: "push.render", trigger_kind: "push", ...fields };
}

export function buildSkipRecord(
  fields: Omit<ScreenSkipRecord, "type" | "source">,
): ScreenSkipRecord {
  return { type: "skip", source: "screen", ...fields };
}

export function buildPacerSkipRecord(
  fields: Omit<PacerSkipRecord, "type" | "source" | "reason">,
): PacerSkipRecord {
  return { type: "skip", source: "dispatcher", reason: "global_gap", ...fields };
}

export function buildCandidateRecord(fields: Omit<CandidateRecord, "type">): CandidateRecord {
  return fields as CandidateRecord;
}

export interface TurnRecordLogDeps {
  /** `@tauri-apps/api/core` invoke. */
  invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

async function defaultDeps(): Promise<TurnRecordLogDeps | undefined> {
  if (!isTauri()) return undefined;
  const { invoke } = await import("@tauri-apps/api/core");
  return { invoke };
}

/**
 * Fire-and-forget append to the day's turns JSONL file. Never throws; a failed
 * write (no Tauri runtime, IPC error, etc.) is caught and logged at debug.
 */
export function appendRecord(
  record: TurnRecord | SkipRecord | RenderRecord | CandidateRecord,
  deps?: TurnRecordLogDeps,
): void {
  const run = async () => {
    const line = JSON.stringify(record);
    const d = deps ?? (await defaultDeps());
    if (!d) return;
    await d.invoke("append_turn_record", { line });
  };
  run().catch((err) => log.debug("append_failed", { error: String(err) }));
}
