import { describe, expect, it } from "vitest";
import type { BusEnvelope } from "./event-bus";
import { familyRulesOf, resolveTriggerFamily } from "./trigger-family";

describe("resolveTriggerFamily — the producer splits an event family", () => {
  it.each([
    ["os_event_watcher", "proactive.dropped", "fell"],
    ["os_event_watcher", "proactive.touch_face", "touch"],
    ["os_event_watcher", "proactive.head_pat", "touch"],
    ["os_event_watcher", "proactive.tap_bored", "touch"],
    ["os_event_watcher", "proactive.window_sit", "moved"],
    ["os_event_watcher", "proactive.peek", "moved"],
    ["os_event_watcher", "proactive.drag_held", "moved"],
    ["screen_watcher", "proactive.screen_app_switched", "screen_app_switched"],
    ["screen_watcher", "proactive.screen_long_session", "screen_long_session"],
    ["screen_watcher", "proactive.dropped", "idle_cue"],
    ["timer_scheduler", "proactive.dropped", "idle_cue"],
    ["timer_scheduler", "proactive.screen_app_switched", "idle_cue"],
    ["timer_scheduler", "proactive.tap_bored", "idle_cue"],
    ["noticing", "proactive.noticed", "noticed"],
    ["letters_source", "proactive.letter_thrown_away", "letter_thrown_away"],
    ["timer_scheduler", "proactive.noticed", "idle_cue"],
    ["urgent_signal_source", "signals.urgent", "signals_urgent"],
    ["os_event_watcher", "signals.batch", "signals_thread_reaction"],
    ["timer_scheduler", "signals.batch", "signals_timer_batch"],
    ["urgent_signal_source", "signals.urgent_catchup", "signals_urgent"],
    ["timer_scheduler", "avatar.jump", null],
  ] as const satisfies readonly (readonly [
    BusEnvelope["source"],
    string,
    string | null,
  ])[])("%s %s", (source, eventName, family) => {
    expect(resolveTriggerFamily({ source, event_name: eventName, payload: {} })).toBe(family);
  });

  it("reads an urgent noticed envelope as noticed_urgent", () => {
    expect(
      resolveTriggerFamily({
        source: "noticing",
        event_name: "proactive.noticed",
        payload: { urgent: true },
      }),
    ).toBe("noticed_urgent");
  });
});

describe("resolveTriggerFamily — a fall she started herself", () => {
  it.each([
    [{ by_user: false }, "self_fall_dropped"],
    [{ by_user: true }, "fell"],
    [{}, "fell"],
  ] as const)("reads proactive.dropped with %j as %s", (payload, family) => {
    expect(
      resolveTriggerFamily({
        source: "os_event_watcher",
        event_name: "proactive.dropped",
        payload,
      }),
    ).toBe(family);
  });
});

describe("resolveTriggerFamily — playful UI triggers", () => {
  it.each([
    ["proactive.ui_resisted", "ui_resisted"],
    ["proactive.ui_quit_cancelled", "ui_quit_cancelled"],
    ["proactive.ui_control_changed", "ui_control_changed"],
  ] as const)("%s maps to %s", (eventName, family) => {
    expect(
      resolveTriggerFamily({ source: "os_event_watcher", event_name: eventName, payload: {} }),
    ).toBe(family);
  });

  it.each([
    "proactive.ui_resisted",
    "proactive.ui_quit_cancelled",
    "proactive.ui_control_changed",
  ] as const)("keeps a timer_scheduler cue named %s as an idle cue", (eventName) => {
    expect(
      resolveTriggerFamily({ source: "timer_scheduler", event_name: eventName, payload: {} }),
    ).toBe("idle_cue");
  });

  it.each([
    "ui_resisted",
    "ui_quit_cancelled",
    "ui_control_changed",
    "letter_thrown_away",
    "touch",
    "moved",
    "fell",
  ] as const)("%s delivers immediately without pacing, do-not-disturb hold, or presence wait", (family) => {
    expect(familyRulesOf(family)).toEqual({
      decidedBy: "always",
      paced: false,
      dnd: "pass",
      waitsForPresence: false,
      waitClass: "now",
      expiry: "none",
    });
  });
});

describe("familyRulesOf — noticed", () => {
  it("is paced, held by do-not-disturb, waits for presence, ranks in the room and has no expiry", () => {
    const family = resolveTriggerFamily({ source: "noticing", event_name: "proactive.noticed" });
    expect(family).toBe("noticed");
    expect(familyRulesOf(family)).toEqual({
      decidedBy: "whether",
      paced: true,
      dnd: "hold",
      waitsForPresence: true,
      waitClass: "room",
      expiry: "none",
    });
  });
});
