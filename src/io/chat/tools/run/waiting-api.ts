/** yui.waiting: what the character has not spoken to yet, as short rows. */

import type {
  CandidateOutcome,
  CandidateReason,
  CandidateRecord,
  Hold,
} from "../../record/turn-record-log";
import type { YuiMethod, YuiNamespace } from "./namespace";

/** One waiting row the window's wiring builds from the dispatcher's list and the signal buffers. */
export interface WaitingItem {
  id: string;
  kind: string;
  label?: string;
  /** Epoch ms the item came up. */
  at: number;
  /** What read(id) answers: the projected waiting item, or the signal group. */
  detail: unknown;
}

/** One ended candidate as yui.waiting.ended lists it, in the local clock. */
interface EndedRow {
  ended: string;
  kind: string;
  label?: string;
  due: string;
  holds: Hold[];
  outcome: CandidateOutcome;
  reason?: CandidateReason;
}

const WAITING_DECLARATION = `  waiting: {
    /** What the character has not spoken to yet: one short row per waiting entry and buffered signal group (id, kind, label, local clock, minutes waited). */
    list(): Promise<string[]>;
    /** One row from list() in full, by its id. */
    read(id: string): Promise<unknown>;
    /** How her own turns ended in the last hours (default 24, at most 336): counts first, then the newest 40. A candidate that was dropped before it waited is included. */
    ended(hours?: number): Promise<object>;
  };`;

const MIN_HOURS = 1;
const MAX_HOURS = 336; // The record files are kept 14 days.
const ROW_LIMIT = 40;
const HOUR_MS = 3_600_000;

const pad = (value: number): string => String(value).padStart(2, "0");

/** Local wall-clock `HH:MM`. */
function clockOf(at: number): string {
  const date = new Date(at);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Local wall-clock `YYYY-MM-DD HH:MM`. */
function stampOf(at: number): string {
  const date = new Date(at);
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day} ${clockOf(at)}`;
}

/** The whole minutes since `at`, never negative. */
function minutesSince(at: number, now: number): number {
  return Math.max(0, Math.round((now - at) / 60_000));
}

/** One row: `w3 schedule "Lunch" 12:00 local, 40min`, with a signal's label unquoted. */
function rowOf(item: WaitingItem, now: number): string {
  const label =
    item.label === undefined ? "" : item.kind === "signal" ? ` ${item.label}` : ` "${item.label}"`;
  return `${item.id} ${item.kind}${label} ${clockOf(item.at)} local, ${minutesSince(item.at, now)}min`;
}

function endedRowOf(record: CandidateRecord): EndedRow {
  return {
    ended: stampOf(record.ts),
    kind: record.kind,
    ...(record.label === undefined ? {} : { label: record.label }),
    due: stampOf(record.due_at),
    holds: record.holds,
    outcome: record.outcome,
    ...(record.reason === undefined ? {} : { reason: record.reason }),
  };
}

export function createWaitingApi(port: {
  waiting(): WaitingItem[];
  ended(sinceMs: number): Promise<CandidateRecord[]>;
}): YuiNamespace {
  const list: YuiMethod = async () => {
    const now = Date.now();
    return port.waiting().map((item) => rowOf(item, now));
  };

  const read: YuiMethod = async (_signal, id) => {
    if (typeof id !== "string" || id.length === 0)
      throw new TypeError("yui.waiting.read: id must be a non-empty string");
    const item = port.waiting().find((candidate) => candidate.id === id);
    return item ? item.detail : `error: unknown waiting item: ${id}`;
  };

  const ended: YuiMethod = async (_signal, hours) => {
    const given = hours === undefined ? 24 : hours;
    if (typeof given !== "number" || !Number.isFinite(given))
      throw new TypeError("yui.waiting.ended: hours must be a number");
    const span = Math.min(MAX_HOURS, Math.max(MIN_HOURS, given));
    const records = await port.ended(Date.now() - span * HOUR_MS);
    const counts: Record<CandidateOutcome, number> = {
      spoken: 0,
      silent: 0,
      expired: 0,
      dropped: 0,
    };
    const held: Record<Hold, number> = { dnd: 0, gap: 0, away: 0, cap: 0 };
    for (const record of records) {
      counts[record.outcome] += 1;
      for (const hold of record.holds) held[hold] += 1;
    }
    const rows = [...records]
      .sort((a, b) => b.ts - a.ts)
      .slice(0, ROW_LIMIT)
      .map(endedRowOf);
    const tally = Object.entries(counts)
      .map(([outcome, count]) => `${count} ${outcome}`)
      .join(", ");
    return {
      summary: `${records.length} ended in ${span}h: ${tally}`,
      counts,
      held,
      rows,
      omitted: records.length - rows.length,
    };
  };

  return { methods: { list, read, ended }, declaration: WAITING_DECLARATION };
}
