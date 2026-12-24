/** trigger-family.decided.test.ts — who decides each family, and the urgent noticed family. */

import { describe, expect, it } from "vitest";
import { FAMILY_RULES, familyRulesOf, resolveTriggerFamily } from "./trigger-family";

describe("trigger families — decidedBy", () => {
  it("assigns every family to who decides it", () => {
    const expected: Record<string, "always" | "timing" | "whether"> = {
      user_turn: "always",
      idle_cue: "whether",
      schedule_cue: "always",
      screen_app_switched: "whether",
      screen_long_session: "whether",
      touch: "always",
      moved: "always",
      fell: "always",
      self_fall_dropped: "always",
      first_activity: "always",
      signals_timer_batch: "timing",
      signals_thread_reaction: "always",
      signals_urgent: "always",
      addressed: "always",
      relation_shift: "always",
      focus_ended: "always",
      focus_break_ended: "always",
      ui_resisted: "always",
      ui_quit_cancelled: "always",
      ui_control_changed: "always",
      noticed: "whether",
      noticed_urgent: "whether",
    };
    const rules = FAMILY_RULES as Record<string, { decidedBy?: string }>;
    expect(Object.keys(rules).sort()).toEqual(Object.keys(expected).sort());
    for (const [family, decidedBy] of Object.entries(expected)) {
      expect(rules[family]?.decidedBy, family).toBe(decidedBy);
    }
  });

  it("reads an urgent noticed envelope as noticed_urgent", () => {
    expect(
      resolveTriggerFamily({
        source: "noticing",
        event_name: "proactive.noticed",
        payload: { urgent: true },
      }),
    ).toBe("noticed_urgent");
    expect(
      resolveTriggerFamily({ source: "noticing", event_name: "proactive.noticed", payload: {} }),
    ).toBe("noticed");
  });

  it("keeps noticed_urgent unpaced, held by do-not-disturb and presence, with no expiry", () => {
    expect(familyRulesOf("noticed_urgent" as never)).toEqual({
      paced: false,
      dnd: "hold",
      waitsForPresence: true,
      waitClass: "room",
      expiry: "none",
      decidedBy: "whether",
    });
  });
});
