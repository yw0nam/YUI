/** trigger-family.decided.test.ts — who decides each family, and the urgent noticed family. */

import { describe, expect, it } from "vitest";
import { resolveTriggerFamily } from "./trigger-family";

describe("trigger families — decidedBy", () => {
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
});
