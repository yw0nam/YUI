import { describe, expect, it } from "vitest";
import type { BusEnvelope } from "./event-bus";
import { resolveTriggerFamily } from "./trigger-family";

describe("resolveTriggerFamily — the producer splits an event family", () => {
  it.each([
    ["os_event_watcher", "proactive.dropped", "gesture_reaction"],
    ["os_event_watcher", "proactive.touch_face", "gesture_reaction"],
    ["screen_watcher", "proactive.screen_app_switched", "screen_app_switched"],
    ["screen_watcher", "proactive.screen_long_session", "screen_long_session"],
    ["screen_watcher", "proactive.dropped", "idle_cue"],
    ["timer_scheduler", "proactive.dropped", "idle_cue"],
    ["timer_scheduler", "proactive.screen_app_switched", "idle_cue"],
    ["timer_scheduler", "proactive.tap_bored", "idle_cue"],
    ["urgent_signal_source", "signals.urgent", "signals_urgent"],
    ["os_event_watcher", "signals.batch", "signals_thread_reaction"],
    ["timer_scheduler", "signals.batch", "signals_timer_batch"],
    ["timer_scheduler", "signals.catchup", "signals_timer_batch"],
    ["timer_scheduler", "avatar.jump", null],
  ] as const satisfies readonly (readonly [
    BusEnvelope["source"],
    string,
    string | null,
  ])[])("%s %s", (source, eventName, family) => {
    expect(resolveTriggerFamily({ source, event_name: eventName, payload: {} })).toBe(family);
  });

  it("reads proactive.dropped with by_user false as self_fall_dropped", () => {
    expect(
      resolveTriggerFamily({
        source: "os_event_watcher",
        event_name: "proactive.dropped",
        payload: { by_user: false },
      }),
    ).toBe("self_fall_dropped");
  });
});
