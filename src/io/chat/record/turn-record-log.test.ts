/**
 * turn-record-log.test.ts — record builders + fire-and-forget append to the turns JSONL file.
 */

import { describe, expect, it, vi } from "vitest";
import type { ClientContext } from "../../../contract";
import {
  appendRecord,
  buildCandidateRecord,
  buildTurnRecord,
  type TurnRecordLogDeps,
} from "./turn-record-log";

const CLIENT_CONTEXT: ClientContext = {
  env: { timestamp: "2026-08-18T10:00:00+09:00", timezone: "Asia/Seoul" },
  trigger: { kind: "user" },
};

describe("turn-record-log — buildTurnRecord", () => {
  it("shapes a spoken turn record", () => {
    const record = buildTurnRecord({
      ts: 1_000,
      event_name: "user.text_submitted",
      trigger_kind: "user",
      client_context: CLIENT_CONTEXT,
      spoke_text: true,
    });
    expect(record).toEqual({
      type: "turn",
      ts: 1_000,
      event_name: "user.text_submitted",
      trigger_kind: "user",
      client_context: CLIENT_CONTEXT,
      spoke_text: true,
    });
  });

  it("shapes a silent turn record (spoke_text: false)", () => {
    const record = buildTurnRecord({
      ts: 2_000,
      event_name: "proactive.cowork",
      trigger_kind: "proactive",
      client_context: CLIENT_CONTEXT,
      spoke_text: false,
    });
    expect(record.spoke_text).toBe(false);
    expect(record.type).toBe("turn");
  });
});

describe("turn-record-log — appendRecord", () => {
  it("writes a candidate line whose first key is type", () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const deps: TurnRecordLogDeps = { invoke };
    const record = buildCandidateRecord({
      ts: 5_000,
      preset_id: "yui",
      event_name: "schedule.lunch",
      kind: "schedule",
      label: "Lunch",
      due_at: 4_000,
      holds: ["away", "gap"],
      outcome: "expired",
      reason: "time",
    });

    appendRecord(record, deps);

    expect(invoke).toHaveBeenCalledOnce();
    const [cmd, args] = invoke.mock.calls[0];
    expect(cmd).toBe("append_turn_record");
    expect(Object.keys(JSON.parse((args as { line: string }).line))[0]).toBe("type");
  });

  it("invokes append_turn_record with the JSON-stringified line", () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const deps: TurnRecordLogDeps = { invoke };
    const record = buildTurnRecord({
      ts: 1_000,
      event_name: "user.text_submitted",
      trigger_kind: "user",
      client_context: CLIENT_CONTEXT,
      spoke_text: true,
    });

    appendRecord(record, deps);

    expect(invoke).toHaveBeenCalledOnce();
    const [cmd, args] = invoke.mock.calls[0];
    expect(cmd).toBe("append_turn_record");
    expect(JSON.parse((args as { line: string }).line)).toEqual(record);
  });

  it("never throws when invoke rejects — failure is swallowed", async () => {
    const invoke = vi.fn().mockRejectedValue(new Error("ipc down"));
    const deps: TurnRecordLogDeps = { invoke };
    const record = buildCandidateRecord({
      ts: 3_000,
      preset_id: "yui",
      event_name: "proactive.idle_long",
      kind: "proactive",
      due_at: 2_000,
      holds: ["dnd"],
      outcome: "dropped",
      reason: "stopped",
    });

    expect(() => appendRecord(record, deps)).not.toThrow();
    // let the internal rejection settle without surfacing as unhandled.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
