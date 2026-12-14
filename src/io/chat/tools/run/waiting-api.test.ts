/** waiting-api.test.ts — yui.waiting lists the waiting rows and reads one in full. */

process.env.TZ = "UTC";

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CandidateOutcome,
  CandidateReason,
  CandidateRecord,
  Hold,
} from "../../record/turn-record-log";
import { createWaitingApi, type WaitingItem } from "./waiting-api";

const previousTz = process.env.TZ;
afterAll(() => {
  process.env.TZ = previousTz;
});

const NOW = Date.UTC(2026, 0, 3, 5, 6); // 2026-01-03 05:06 local
const MIN = 60_000;
const signal = new AbortController().signal;

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(NOW);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const GROUP = {
  envelope: {
    source: "github",
    event_type: "pr_review",
    delivery: "batched" as const,
    event_id: "d-42",
    occurred_at: NOW - 9 * MIN,
  },
  items: [{ pr: 12 }],
};

const entry = (over: Partial<WaitingItem> = {}): WaitingItem => ({
  id: "w3",
  kind: "schedule",
  label: "Lunch",
  at: NOW - 40 * MIN,
  detail: { kind: "schedule", at: NOW - 40 * MIN, cue: { label: "Lunch" } },
  ...over,
});

const api = (items: WaitingItem[]) =>
  createWaitingApi({ waiting: () => items, ended: async () => [] });

describe("yui.waiting.list", () => {
  it("writes one short row per entry and signal group with the local clock and minutes waited", async () => {
    const list = api([
      entry(),
      entry({ id: "w5", kind: "milestone", label: "first_activity", at: NOW - 120 * MIN }),
      {
        id: "sig:d-42",
        kind: "signal",
        label: "github/pr_review",
        at: GROUP.envelope.occurred_at,
        detail: GROUP,
      },
    ]).methods.list;

    expect(await list(signal)).toEqual([
      'w3 schedule "Lunch" 04:26 local, 40min',
      'w5 milestone "first_activity" 03:06 local, 120min',
      "sig:d-42 signal github/pr_review 04:57 local, 9min",
    ]);
    expect(await api([]).methods.list(signal)).toEqual([]);
  });
});

describe("yui.waiting.read", () => {
  it("answers one entry or one signal group in full, and an unknown id as an error value", async () => {
    const waiting = api([
      entry(),
      {
        id: "sig:d-42",
        kind: "signal",
        label: "github/pr_review",
        at: GROUP.envelope.occurred_at,
        detail: GROUP,
      },
    ]);

    expect(await waiting.methods.read(signal, "w3")).toEqual(entry().detail);
    expect(await waiting.methods.read(signal, "sig:d-42")).toEqual(GROUP);
    expect(await waiting.methods.read(signal, "nope")).toBe("error: unknown waiting item: nope");
  });

  it("throws for an id that is not a non-empty string", async () => {
    await expect(api([entry()]).methods.read(signal, 5)).rejects.toThrow(
      new TypeError("yui.waiting.read: id must be a non-empty string"),
    );
  });
});

const HOUR = 60 * MIN;

/** 45 ended candidates a minute apart, oldest first as the shell reads them: 20 spoken, 3 silent, 12 expired, 10 dropped. */
const RECORDS: CandidateRecord[] = Array.from({ length: 45 }, (_, index) => {
  const i = 44 - index;
  const ts = NOW - i * MIN;
  const outcome: CandidateOutcome =
    i < 20 ? "spoken" : i < 23 ? "silent" : i < 35 ? "expired" : "dropped";
  const reason: CandidateReason | undefined =
    outcome === "expired" ? "time" : outcome === "dropped" ? "waiting_evicted" : undefined;
  const holds: Hold[] = i < 20 ? ["dnd"] : i < 23 ? ["gap"] : i < 35 ? ["away"] : [];
  return {
    type: "candidate",
    ts,
    preset_id: "yui",
    event_name: `schedule.${i}`,
    kind: "schedule",
    label: "Lunch",
    due_at: ts - HOUR,
    holds,
    outcome,
    ...(reason === undefined ? {} : { reason }),
  };
});

type Report = {
  summary: string;
  counts: Record<string, number>;
  held: Record<string, number>;
  rows: Record<string, unknown>[];
  omitted: number;
};

const endedApi = () => {
  const port = vi.fn(async (_sinceMs: number): Promise<CandidateRecord[]> => RECORDS);
  return { port, ended: createWaitingApi({ waiting: () => [], ended: port }).methods.ended };
};

describe("yui.waiting.ended", () => {
  it("counts every record, then lists the newest 40 with their local clocks", async () => {
    const report = (await endedApi().ended(signal)) as Report;

    expect(report.summary).toBe("45 ended in 24h: 20 spoken, 3 silent, 12 expired, 10 dropped");
    expect(report.counts).toEqual({ spoken: 20, silent: 3, expired: 12, dropped: 10 });
    expect(report.held).toEqual({ dnd: 20, gap: 3, away: 12, cap: 0 });
    expect(report.rows.map((row) => row.ended)).toEqual([
      "2026-01-03 05:06",
      "2026-01-03 05:05",
      "2026-01-03 05:04",
      "2026-01-03 05:03",
      "2026-01-03 05:02",
      "2026-01-03 05:01",
      "2026-01-03 05:00",
      "2026-01-03 04:59",
      "2026-01-03 04:58",
      "2026-01-03 04:57",
      "2026-01-03 04:56",
      "2026-01-03 04:55",
      "2026-01-03 04:54",
      "2026-01-03 04:53",
      "2026-01-03 04:52",
      "2026-01-03 04:51",
      "2026-01-03 04:50",
      "2026-01-03 04:49",
      "2026-01-03 04:48",
      "2026-01-03 04:47",
      "2026-01-03 04:46",
      "2026-01-03 04:45",
      "2026-01-03 04:44",
      "2026-01-03 04:43",
      "2026-01-03 04:42",
      "2026-01-03 04:41",
      "2026-01-03 04:40",
      "2026-01-03 04:39",
      "2026-01-03 04:38",
      "2026-01-03 04:37",
      "2026-01-03 04:36",
      "2026-01-03 04:35",
      "2026-01-03 04:34",
      "2026-01-03 04:33",
      "2026-01-03 04:32",
      "2026-01-03 04:31",
      "2026-01-03 04:30",
      "2026-01-03 04:29",
      "2026-01-03 04:28",
      "2026-01-03 04:27",
    ]);
    expect(report.rows[0]).toEqual({
      ended: "2026-01-03 05:06",
      kind: "schedule",
      label: "Lunch",
      due: "2026-01-03 04:06",
      holds: ["dnd"],
      outcome: "spoken",
    });
    expect(report.rows[23]).toEqual({
      ended: "2026-01-03 04:43",
      kind: "schedule",
      label: "Lunch",
      due: "2026-01-03 03:43",
      holds: ["away"],
      outcome: "expired",
      reason: "time",
    });
    expect(report.rows[39]).toEqual({
      ended: "2026-01-03 04:27",
      kind: "schedule",
      label: "Lunch",
      due: "2026-01-03 03:27",
      holds: [],
      outcome: "dropped",
      reason: "waiting_evicted",
    });
    expect(report.omitted).toBe(5);
  });

  it("throws for hours that is not a finite number", async () => {
    await expect(endedApi().ended(signal, "x")).rejects.toThrow(
      new TypeError("yui.waiting.ended: hours must be a number"),
    );
    await expect(endedApi().ended(signal, Infinity)).rejects.toThrow(
      new TypeError("yui.waiting.ended: hours must be a number"),
    );
  });

  it("asks for the clamped 336 hours", async () => {
    const { port, ended } = endedApi();

    await ended(signal, 1000);

    expect(port).toHaveBeenCalledExactlyOnceWith(NOW - 336 * HOUR);

    const below = endedApi();
    await below.ended(signal, 0);

    expect(below.port).toHaveBeenCalledExactlyOnceWith(NOW - 1 * HOUR);
  });
});
