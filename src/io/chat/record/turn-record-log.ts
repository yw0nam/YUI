/**
 * Turn-record JSONL — long-horizon speak-rate/suppression analysis source.
 *
 * One JSON line per completed backend turn ("turn"), per WebSocket `render` frame ("turn"), and per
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

/** A backend turn that arrived as a WebSocket `render` frame — the client fired no trigger for it. */
export interface RenderRecord {
  type: "turn";
  ts: number;
  event_name: "websocket.render";
  trigger_kind: "websocket";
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
  return { type: "turn", event_name: "websocket.render", trigger_kind: "websocket", ...fields };
}

export function buildCandidateRecord(fields: Omit<CandidateRecord, "type">): CandidateRecord {
  return { type: "candidate", ...fields };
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
  record: TurnRecord | RenderRecord | CandidateRecord,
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
