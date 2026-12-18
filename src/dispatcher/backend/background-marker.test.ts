import { describe, expect, it } from "vitest";
import type { TriggerMeta } from "../../contract";
import { backgroundMarker } from "./background-marker";

const addressed = { source: "addressed_source", event_name: "addressed.character" } as const;

describe("backgroundMarker — addressed markers", () => {
  it("names the speaker for addressed.character", () => {
    expect(
      backgroundMarker(addressed, {
        addressed: { from: "perlica", text: "natsume, you took my chair", ts: 1 },
      } as TriggerMeta),
    ).toBe("(perlica just spoke to you)");
  });

  it("falls back to the default marker when the addressed field is absent", () => {
    expect(backgroundMarker(addressed, {} as TriggerMeta)).toBe(
      "(something just caught your attention)",
    );
  });

  it("collapses newlines and clamps a long speaker name to one line", () => {
    const from = `perlica\n\n${"x".repeat(60)}`;
    const marker = backgroundMarker(addressed, {
      addressed: { from, text: "natsume, you took my chair", ts: 1 },
    } as TriggerMeta);
    expect(marker).toBe(`(perlica ${"x".repeat(32)} just spoke to you)`);
    expect(marker).not.toContain("\n");
  });
});

describe("backgroundMarker — signals markers", () => {
  it.each([
    ["urgent_signal_source", "signals.urgent", "(something urgent just came in for you)"],
    ["timer_scheduler", "signals.catchup", "(signals piled up for you)"],
    ["urgent_signal_source", "signals.urgent_catchup", "(urgent things piled up for you)"],
  ] as const)("%s %s", (source, eventName, marker) => {
    expect(backgroundMarker({ source, event_name: eventName }, {} as TriggerMeta)).toBe(marker);
  });
});

describe("backgroundMarker — playful UI markers", () => {
  it.each([
    ["proactive.ui_resisted", "(you playfully pushed away my button)"],
    ["proactive.ui_quit_cancelled", "(I decided not to quit after all)"],
    ["proactive.ui_control_changed", "(I just changed one of your controls)"],
  ] as const)("playful UI marker for %s", (eventName, marker) => {
    expect(
      backgroundMarker({ source: "os_event_watcher", event_name: eventName }, {} as TriggerMeta),
    ).toBe(marker);
  });
});
