/** context-builder.noticed-does.test.ts — what she does rides the noticed payload and its headline. */

import { describe, expect, it } from "vitest";
import type { BusEnvelope } from "../core/event-bus";
import { renderClientContext } from "./client-context-text";
import { buildClientContext } from "./context-builder";

const CTX = { env: { timestamp: "2026-07-31T09:30:00+09:00", timezone: "Asia/Seoul" } } as never;
const NOW = 1_717_000_600_000;

const noticed = (does: string): BusEnvelope => ({
  seq_id: 1,
  source: "noticing",
  event_name: "proactive.noticed",
  ts: NOW,
  payload: {
    reason: "stuck",
    label: "Stuck",
    applies: "The same error comes back.",
    does,
    moment: "settle",
    window: { app: "Safari", title: "Error 500" },
  },
});

describe("noticed does", () => {
  it("projects does into the noticed trigger", () => {
    const client = buildClientContext(CTX, noticed("Check the error."));
    expect(client.trigger.noticed).toMatchObject({ does: "Check the error." });
  });

  it("prints does on the noticed headline and omits a blank one", () => {
    const line = renderClientContext(buildClientContext(CTX, noticed("Check the error.")), NOW);
    expect(line).toContain("; does: Check the error.; now:");
    const blank = buildClientContext(CTX, noticed("   "));
    expect(blank.trigger.noticed).toMatchObject({ does: "   " });
    expect(renderClientContext(blank, NOW)).not.toContain("does:");
  });
});
