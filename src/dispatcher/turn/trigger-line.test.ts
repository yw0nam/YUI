import { beforeEach, describe, expect, it } from "vitest";
import { setLocale, t } from "../../ui/i18n";
import type { BusEnvelope } from "../core/event-bus";
import { triggerLineOf } from "./trigger-line";

function envOf(
  over: Pick<BusEnvelope, "source" | "event_name"> & Partial<BusEnvelope>,
): BusEnvelope {
  return { ts: 0, ...over };
}

describe("triggerLineOf", () => {
  beforeEach(() => {
    setLocale("en");
  });
  it("names a schedule cue with its time and label", () => {
    expect(
      triggerLineOf(
        envOf({
          source: "timer_scheduler",
          event_name: "schedule.morning",
          payload: { cue_id: "morning", label: "Morning greeting", context: "", time: "09:00" },
        }),
        t,
      ),
    ).toBe("09:00 Morning greeting");
  });

  it("names an idle cue by its label", () => {
    expect(
      triggerLineOf(
        envOf({
          source: "timer_scheduler",
          event_name: "proactive.checkin",
          payload: { cue_id: "checkin", label: "Gentle check" },
        }),
        t,
      ),
    ).toBe("Gentle check");
  });

  it("reads an idle cue whose id looks like a gesture as an idle cue", () => {
    expect(
      triggerLineOf(
        envOf({
          source: "timer_scheduler",
          event_name: "proactive.tap_bored",
          payload: { cue_id: "tap_bored", label: "Gentle check" },
        }),
        t,
      ),
    ).toBe("Gentle check");
  });

  it("names the day's first meeting", () => {
    expect(
      triggerLineOf(
        envOf({ source: "os_event_watcher", event_name: "time_milestone.first_activity" }),
        t,
      ),
    ).toBe("First time today");
  });

  it("names the app a screen switch landed on", () => {
    expect(
      triggerLineOf(
        envOf({
          source: "screen_watcher",
          event_name: "proactive.screen_app_switched",
          payload: { transition: "app_switched", app: "Slack", dwell_min: 2 },
        }),
        t,
      ),
    ).toBe("Switched to Slack");
  });

  it("names a noticed turn by its label", () => {
    expect(
      triggerLineOf(
        envOf({
          source: "noticing",
          event_name: "proactive.noticed",
          payload: {
            reason: "stuck",
            label: "Stuck",
            applies: "The same error comes back.",
            moment: "settle",
            window: { app: "Safari", title: "Error 500" },
            earlier: { app: "Safari", title: "Error 500", day: "2026-12-20" },
          },
        }),
        t,
      ),
    ).toBe("Stuck");
  });

  it("names the character that spoke to her", () => {
    expect(
      triggerLineOf(
        envOf({
          source: "addressed_source",
          event_name: "addressed.character",
          payload: { from: "natsume", name: "Natsume", line: "Hi" },
        }),
        t,
      ),
    ).toBe("Natsume spoke to her");
  });

  it("names a bundle by its first line and counts the other members and groups", () => {
    expect(
      triggerLineOf(
        envOf({
          source: "timer_scheduler",
          event_name: "schedule.lunch",
          payload: {
            cue_id: "lunch",
            label: "Lunch",
            time: "12:00",
            waited: [
              {
                source: "timer_scheduler",
                event_name: "schedule.walk",
                ts: 1,
                payload: { cue_id: "walk", label: "Walk", time: "12:10" },
              },
              {
                source: "screen_watcher",
                event_name: "proactive.screen_app_switched",
                ts: 2,
                payload: { transition: "app_switched", app: "Slack", dwell_min: 2 },
              },
            ],
            signals: [
              { envelope: {}, items: [] },
              { envelope: {}, items: [] },
            ],
          },
        }),
        t,
      ),
    ).toBe("12:00 Lunch +4");
  });

  it("takes the first line a waited member carries when the top has none", () => {
    expect(
      triggerLineOf(
        envOf({
          source: "os_event_watcher",
          event_name: "proactive.dropped",
          payload: {
            cue_id: "dropped",
            label: "dropped",
            waited: [
              {
                source: "os_event_watcher",
                event_name: "proactive.dropped",
                ts: 1,
                payload: { cue_id: "dropped", label: "dropped" },
              },
              {
                source: "timer_scheduler",
                event_name: "schedule.lunch",
                ts: 2,
                payload: { label: "Lunch", time: "12:00" },
              },
            ],
          },
        }),
        t,
      ),
    ).toBe("12:00 Lunch +2");
  });

  it("shows no line for a user turn that carries waited members", () => {
    const waited = [
      {
        source: "timer_scheduler",
        event_name: "schedule.lunch",
        ts: 1,
        payload: { label: "Lunch", time: "12:00" },
      },
    ];
    const signals = [{ envelope: {}, items: [] }];

    expect(
      triggerLineOf(
        envOf({
          source: "user_input_source",
          event_name: "user.text_submitted",
          payload: { text: "hi", waited, signals },
        }),
        t,
      ),
    ).toBeNull();
    expect(
      triggerLineOf(
        envOf({
          source: "timer_scheduler",
          event_name: "schedule.walk",
          payload: { label: "Walk", time: "12:10", waited, signals },
        }),
        t,
      ),
    ).toBe("12:10 Walk +2");
  });

  it("counts a waited member only when it carries an event name and a numeric ts", () => {
    expect(
      triggerLineOf(
        envOf({
          source: "timer_scheduler",
          event_name: "schedule.lunch",
          payload: {
            label: "Lunch",
            time: "12:00",
            waited: [
              {
                source: "timer_scheduler",
                event_name: "schedule.walk",
                ts: 1,
                payload: { label: "Walk", time: "12:10" },
              },
              {
                source: "timer_scheduler",
                event_name: "schedule.tea",
                ts: "2",
                payload: { label: "Tea", time: "12:20" },
              },
              {
                source: "timer_scheduler",
                payload: { label: "None", time: "12:30" },
              },
            ],
          },
        }),
        t,
      ),
    ).toBe("12:00 Lunch +1");
  });

  it.each<[string, string, Record<string, unknown>]>([
    ["a resisted control", "proactive.ui_resisted", { action: "quit", label: "quit" }],
    ["a quit cancel", "proactive.ui_quit_cancelled", { label: "quit" }],
    [
      "a changed control",
      "proactive.ui_control_changed",
      { control: "voice_muted", value: "muted", label: "Voice: None" },
    ],
  ])("shows no trigger line for playful UI %s even when its payload carries a label", (_name, eventName, payload) => {
    expect(
      triggerLineOf(
        envOf({
          source: "os_event_watcher",
          event_name: eventName,
          payload,
        }),
        t,
      ),
    ).toBeNull();
  });

  it.each<[string, BusEnvelope]>([
    [
      "a long session",
      envOf({
        source: "screen_watcher",
        event_name: "proactive.screen_long_session",
        payload: { transition: "long_session", app: "Slack", dwell_min: 45 },
      }),
    ],
    [
      "a gesture",
      envOf({
        source: "os_event_watcher",
        event_name: "proactive.dropped",
        payload: { cue_id: "dropped", label: "dropped from mid-air" },
      }),
    ],
    ["a signal turn", envOf({ source: "urgent_signal_source", event_name: "signals.urgent" })],
    [
      "a user turn",
      envOf({
        source: "user_input_source",
        event_name: "user.text_submitted",
        payload: { text: "hi" },
      }),
    ],
  ])("shows no trigger line for %s", (_title, env) => {
    expect(triggerLineOf(env, t)).toBeNull();
  });

  it.each([
    [
      "finished",
      { planned_min: 25, elapsed_min: 25, ended_early: false, break_min: 5 },
      "Focus · 25 min",
    ],
    [
      "ended early",
      { planned_min: 25, elapsed_min: 18, ended_early: true, break_min: 5 },
      "Focus · 18 / 25 min",
    ],
    [
      "bundled with signals",
      {
        planned_min: 50,
        elapsed_min: 50,
        ended_early: false,
        break_min: 10,
        waited: [],
        signals: [
          { envelope: {}, items: [] },
          { envelope: {}, items: [] },
        ],
      },
      "Focus · 50 min +2",
    ],
  ])("names a %s focus turn", (_label, payload, expected) => {
    expect(
      triggerLineOf(
        envOf({
          source: "focus_source",
          event_name: "focus.ended",
          payload,
        }),
        t,
      ),
    ).toBe(expected);
  });

  it("names a turn at the end of a break", () => {
    const env = envOf({
      source: "focus_source",
      event_name: "focus.break_ended",
      payload: { planned_min: 25 },
    });
    expect(triggerLineOf(env, t)).toBe("Break over");
  });
});
