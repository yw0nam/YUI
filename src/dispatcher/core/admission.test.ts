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
