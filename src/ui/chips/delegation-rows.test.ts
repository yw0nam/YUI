// @vitest-environment jsdom
/**
 * delegation-rows.test.ts — the delegation list's shared text off the backend's epoch stamps:
 * the relative duration and time wording, and the running-first order.
 */

import { afterEach, describe, expect, it } from "vitest";
import type { DelegationItem } from "../../io/chat/websocket/websocket-frames";
import { type Locale, setLocale } from "../i18n";
import { formatDelegationDuration, formatDelegationTime, sortDelegations } from "./delegation-rows";

const NOW = 1_789_365_900_000;

function running(id: string, startedAgoMs: number): DelegationItem {
  return { id, title: `work ${id}`, started_at: NOW - startedAgoMs, state: "running" };
}

function done(id: string, endedAgoMs: number): DelegationItem {
  return {
    id,
    title: `work ${id}`,
    started_at: NOW - endedAgoMs - 600_000,
    state: "done",
    ended_at: NOW - endedAgoMs,
  };
}

afterEach(() => {
  setLocale("en");
});

describe("formatDelegationDuration — minutes under an hour, hours and minutes above", () => {
  const cases: [Locale, number, string][] = [
    ["en", 4 * 60_000, "4m"],
    ["en", 72 * 60_000, "1h 12m"],
    ["ko", 4 * 60_000, "4분"],
    ["ko", 72 * 60_000, "1시간 12분"],
    ["ja", 4 * 60_000, "4分"],
    ["ja", 72 * 60_000, "1時間12分"],
  ];
  it.each(cases)("formats %ims in %s as %s", (locale, ms, expected) => {
    setLocale(locale);
    expect(formatDelegationDuration(ms)).toBe(expected);
  });

  it("never goes below zero minutes", () => {
    setLocale("ko");
    expect(formatDelegationDuration(-60_000)).toBe("0분");
  });
});

describe("formatDelegationTime — one row's right-side text", () => {
  it("shows the elapsed time for a running item", () => {
    setLocale("ko");
    expect(formatDelegationTime(running("d-1", 4 * 60_000), NOW)).toBe("4분");
  });

  it("shows 'done' with an ago stamp for a finished item", () => {
    setLocale("ko");
    expect(formatDelegationTime(done("d-1", 12 * 60_000), NOW)).toBe("끝남 · 12분 전");
  });

  it("shows the bare done label when the backend sent no ended_at", () => {
    setLocale("ko");
    const item = { ...done("d-1", 0), ended_at: undefined };
    expect(formatDelegationTime(item, NOW)).toBe("끝남");
  });

  it("reads failed with an ago stamp when the status is error", () => {
    expect(formatDelegationTime({ ...done("d-1", 4 * 60_000), status: "error" }, NOW)).toBe(
      "Failed · 4m ago",
    );
  });

  it("reads done for ok", () => {
    expect(formatDelegationTime({ ...done("d-1", 4 * 60_000), status: "ok" }, NOW)).toBe(
      "Done · 4m ago",
    );
  });

  it("reads unknown with an ago stamp when the outcome is unverifiable", () => {
    expect(formatDelegationTime({ ...done("d-1", 4 * 60_000), status: "unknown" }, NOW)).toBe(
      "Outcome unverified · 4m ago",
    );
  });

  it("reads the bare unknown label when the backend sent no ended_at", () => {
    setLocale("ko");
    const item = { ...done("d-1", 0), status: "unknown" as const, ended_at: undefined };
    expect(formatDelegationTime(item, NOW)).toBe("결과 확인 필요");
  });
});

describe("sortDelegations — running first, each group in the backend's order", () => {
  it("partitions done items behind running ones", () => {
    const items = [
      done("d-3", 60_000),
      running("d-1", 60_000),
      done("d-4", 60_000),
      running("d-2", 60_000),
    ];
    expect(sortDelegations(items).map((d) => d.id)).toEqual(["d-1", "d-2", "d-3", "d-4"]);
  });
});
