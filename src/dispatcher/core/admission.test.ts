import { describe, expect, it } from "vitest";
import { createAdmission } from "./admission";
import type { BusEnvelope } from "./event-bus";

const cue: BusEnvelope = { source: "timer_scheduler", event_name: "proactive.idle_long", ts: 0 };
const typed: BusEnvelope = {
  source: "user_input_source",
  event_name: "user.text_submitted",
  ts: 0,
};

describe("createAdmission", () => {
  it("holds a self-started cue and admits user input while the hold is on", () => {
    const admission = createAdmission({
      guardrails: { canSpend: () => true },
      isDndOn: () => true,
      isPresent: () => true,
    });

    expect(admission.heldByDnd(cue)).toBe(true);
    expect(admission.admissible(typed)).toBe(true);
  });
});

describe("createAdmission — droppedByDnd", () => {
  const fall = (
    payload: Record<string, unknown>,
    over: Partial<BusEnvelope> = {},
  ): BusEnvelope => ({
    source: "os_event_watcher",
    event_name: "proactive.dropped",
    ts: 0,
    payload,
    ...over,
  });
  const admission = (dnd: boolean) =>
    createAdmission({ guardrails: { canSpend: () => true }, isDndOn: () => dnd });

  it("drops a fall she started herself while do-not-disturb is on", () => {
    expect(admission(true).droppedByDnd(fall({ by_user: false }))).toBe(true);
  });

  it("keeps the user's own fall, an overridden one, and any fall once do-not-disturb is off", () => {
    expect(admission(true).droppedByDnd(fall({ by_user: true }))).toBe(false);
    expect(admission(true).droppedByDnd(fall({ by_user: false }, { dnd_override: true }))).toBe(
      false,
    );
    expect(admission(false).droppedByDnd(fall({ by_user: false }))).toBe(false);
  });
});
