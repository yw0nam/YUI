/**
 * window-active-hours.test.ts — one pet window's pacing and hold.
 *
 * Pins the gap the base and span paces scale, the minute-boundary recompute, the
 * off span's do-not-disturb, Rest and quiet with their ends, edited spans over the card,
 * and per-window independence.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { validatePersona } from "../../../config/validators/persona/persona";
import type { PersonaConfig } from "../../../config/validators/persona/types";
import { createEventBus } from "../../../dispatcher/core/event-bus";
import { createActiveHoursSettings } from "../../../settings/active-hours/active-hours-settings";
import {
  type BasePace,
  createBasePaceSettings,
} from "../../../settings/active-hours/base-pace-settings";
import type { Span } from "../../../settings/active-hours/spans";
import { createAgentSettings } from "../../../settings/backend/agent-settings";
import type { PersistedStorage } from "../../../settings/persisted-store";
import type { RestChoice } from "../../../settings/rest/rest-choices";
import { createRestSettings, type RestRecord } from "../../../settings/rest/rest-settings";
import { createProactiveGapStore } from "../../../settings/settings-stores";
import { setLocale } from "../../../ui/i18n";
import { wireFocusEnded } from "../wire/wire-focus-ended";
import {
  type BreakEnded,
  createWindowActiveHours,
  type FocusEnded,
  type WindowActiveHours,
} from "./window-active-hours";

const PERSONA: PersonaConfig = validatePersona(
  "configs/persona.json",
  JSON.parse(readFileSync(resolve(process.cwd(), "configs/persona.json"), "utf-8")),
);

function memoryStorage<T>(): PersistedStorage<T> {
  let saved: T | null = null;
  return {
    load: () => saved,
    save: (s) => {
      saved = s;
    },
  };
}

const allHours: WindowActiveHours[] = [];

function build(
  opts: {
    spans?: Span[];
    rest?: RestChoice;
    restStorage?: PersistedStorage<RestRecord>;
    gapMs?: number;
    base?: BasePace;
  } = {},
) {
  const activeHoursSettings = createActiveHoursSettings({ storage: memoryStorage() });
  const basePaceSettings = createBasePaceSettings({ storage: memoryStorage() });
  const agentSettings = createAgentSettings({ storage: memoryStorage() });
  const proactiveGapSettings = createProactiveGapStore(memoryStorage());
  const restSettings = createRestSettings({ storage: opts.restStorage ?? memoryStorage() });
  if (opts.rest) restSettings.start(opts.rest);
  if (opts.gapMs !== undefined) proactiveGapSettings.set(opts.gapMs);
  if (opts.spans) activeHoursSettings.setSpans(opts.spans);
  if (opts.base) basePaceSettings.setPace(opts.base);
  const hours = createWindowActiveHours({
    activeHoursSettings,
    basePaceSettings,
    agentSettings,
    proactiveGapSettings,
    restSettings,
  });
  hours.setPersona(PERSONA);
  allHours.push(hours);
  return {
    hours,
    activeHoursSettings,
    basePaceSettings,
    agentSettings,
    proactiveGapSettings,
    restSettings,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  setLocale("en");
});

afterEach(() => {
  for (const hours of allHours.splice(0)) hours.dispose();
  vi.useRealTimers();
});

describe("createWindowActiveHours", () => {
  it.each([
    [9, 1_800_000],
    [14, 600_000],
    [23, 300_000],
  ])("at %i:00 a 10-minute gap reads %i ms by Yui's card spans", (hour, expected) => {
    vi.setSystemTime(new Date(2026, 10, 19, hour, 0, 0));
    const { hours } = build({ gapMs: 600_000 });

    expect(hours.gapMs()).toBe(expected);
  });

  it.each([
    [9, 3],
    [14, 1],
    [23, 0.5],
  ])("at %i:00 the pace factor is %f by Yui's card spans", (hour, expected) => {
    vi.setSystemTime(new Date(2026, 10, 19, hour, 0, 0));
    const { hours } = build({ gapMs: 600_000 });

    expect(hours.paceFactor()).toBe(expected);
  });

  it("crossing 12:00 fires subscribeGap once and the gap becomes 10 minutes", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 11, 59, 30));
    const { hours } = build({ gapMs: 600_000 });
    const cb = vi.fn();
    hours.subscribeGap(cb);
    expect(hours.gapMs()).toBe(1_800_000);

    vi.advanceTimersByTime(30_000);

    expect(cb).toHaveBeenCalledTimes(1);
    expect(hours.gapMs()).toBe(600_000);
  });

  it("an off span enables this pet window's do-not-disturb at 13:00 and clears it at 14:00", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 12, 59, 0));
    const { hours } = build({ spans: [{ start: "13:00", end: "14:00", pace: "off" }] });
    expect(hours.dnd.get()).toEqual({ enabled: false });
    const cb = vi.fn();
    hours.dnd.subscribe(cb);

    vi.advanceTimersByTime(60_000);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenNthCalledWith(1, { enabled: true });

    vi.advanceTimersByTime(3_600_000);
    expect(cb).toHaveBeenCalledTimes(2);
    expect(cb).toHaveBeenNthCalledWith(2, { enabled: false });
  });

  it("with Rest on, the off span's boundaries notify nothing", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 12, 59, 0));
    const { hours } = build({
      rest: "until_off",
      spans: [{ start: "13:00", end: "14:00", pace: "off" }],
    });
    const cb = vi.fn();
    hours.dnd.subscribe(cb);
    expect(hours.dnd.get()).toEqual({ enabled: true });

    vi.advanceTimersByTime(60_000 + 3_600_000);

    expect(hours.dnd.get()).toEqual({ enabled: true });
    expect(cb).not.toHaveBeenCalled();
  });

  it("edited spans override the card, and reset() returns to the card's spans with a notification", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0, 0));
    const { hours, activeHoursSettings } = build({ gapMs: 600_000 });
    const cb = vi.fn();
    hours.subscribeGap(cb);
    expect(hours.gapMs()).toBe(1_800_000);

    activeHoursSettings.setSpans([{ start: "08:00", end: "12:00", pace: "high" }]);
    expect(hours.gapMs()).toBe(300_000);

    activeHoursSettings.reset();
    expect(hours.gapMs()).toBe(1_800_000);
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it("two pet windows with different spans pace independently at the same time", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0, 0));
    const a = build({ gapMs: 600_000, spans: [{ start: "08:00", end: "12:00", pace: "high" }] });
    const b = build({ gapMs: 600_000, spans: [{ start: "08:00", end: "12:00", pace: "low" }] });

    expect(a.hours.gapMs()).toBe(300_000);
    expect(b.hours.gapMs()).toBe(1_800_000);
  });

  it("a low base pace and the 23:00 span read a 1.5 factor and a 15-minute gap", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 23, 0, 0));
    const { hours } = build({ gapMs: 600_000, base: "low" });

    expect(hours.paceFactor()).toBe(1.5);
    expect(hours.gapMs()).toBe(900_000);
  });

  it("a base pace change fires subscribeGap once and rescales the gap", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 23, 0, 0));
    const { hours, basePaceSettings } = build({ gapMs: 600_000 });
    const cb = vi.fn();
    hours.subscribeGap(cb);
    expect(hours.gapMs()).toBe(300_000);

    basePaceSettings.setPace("low");

    expect(cb).toHaveBeenCalledTimes(1);
    expect(hours.gapMs()).toBe(900_000);
  });

  it("a gap store edit fires subscribeGap with the scaled value", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0, 0));
    const { hours, proactiveGapSettings } = build({ gapMs: 600_000 });
    const cb = vi.fn();
    hours.subscribeGap(cb);

    proactiveGapSettings.set(1_200_000);

    expect(cb).toHaveBeenCalledTimes(1);
    expect(hours.gapMs()).toBe(3_600_000);
  });
});

const at = (h: number, m: number, s = 0) => new Date(2026, 10, 19, h, m, s).getTime();

describe("rest()", () => {
  it("reads a Rest until its exact end, then null", () => {
    vi.setSystemTime(at(21, 10));
    const { hours } = build({ rest: "hour", spans: [] });

    expect([hours.rest(at(22, 9, 59) + 999), hours.rest(at(22, 10))]).toEqual([
      { kind: "rest", choice: "hour", startedAt: at(21, 10), endsAt: at(22, 10) },
      null,
    ]);
  });

  it("an off span is one object for a whole minute, and is over when its last minute is", () => {
    vi.setSystemTime(at(13, 59, 10));
    const { hours } = build({ spans: [{ start: "13:00", end: "14:00", pace: "off" }] });
    const quiet = hours.rest();

    vi.setSystemTime(at(13, 59, 50));
    expect(quiet).toEqual({ kind: "quiet", endsAt: at(14, 0) });
    expect(hours.rest()).toBe(quiet);

    // The wake timer has not fired yet.
    vi.setSystemTime(at(14, 0));
    expect([hours.rest(), hours.dnd.get()]).toEqual([null, { enabled: false }]);
  });

  it("outside an off span, reads of one minute take the spans from the store once", () => {
    vi.setSystemTime(at(13, 30));
    const { hours, activeHoursSettings } = build({ spans: [] });
    vi.setSystemTime(at(13, 31));
    const get = vi.spyOn(activeHoursSettings, "get");

    const reads = Array.from({ length: 5 }, () => hours.dnd.get().enabled);

    expect(reads).toEqual([false, false, false, false, false]);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("a span edit and a language change inside the minute are read at once", () => {
    vi.setSystemTime(at(13, 30));
    const offAllDay = [{ start: "00:00", end: "00:00", pace: "off" }];
    const { hours, activeHoursSettings } = build({ spans: [] });
    hours.setPersona({
      ...PERSONA,
      cards: {
        ...PERSONA.cards,
        ko: { ...PERSONA.cards.ko, extensions: { yui: { active_hours: offAllDay } } },
      },
    });
    const read = () => hours.rest()?.kind ?? null;
    const reads = [read()];

    activeHoursSettings.setSpans([{ start: "13:00", end: "15:00", pace: "off" }]);
    reads.push(read());
    activeHoursSettings.reset();
    reads.push(read());
    setLocale("ko");
    reads.push(read());

    expect(reads).toEqual([null, "quiet", null, "quiet"]);
  });

  it("reads null past the end when a late timer has not fired yet", () => {
    vi.setSystemTime(at(21, 10));
    const { hours } = build({ rest: "hour", spans: [] });
    const running = hours.rest()?.choice;

    vi.setSystemTime(at(23, 0));

    expect([running, hours.rest(), hours.dnd.get()]).toEqual(["hour", null, { enabled: false }]);
  });

  it("reads quiet with the span's end once a Rest ends inside an off span", () => {
    vi.setSystemTime(at(13, 30));
    const { hours } = build({
      rest: "hour",
      spans: [{ start: "13:00", end: "15:00", pace: "off" }],
    });

    expect(hours.rest(at(14, 40))).toEqual({ kind: "quiet", endsAt: at(15, 0) });
  });

  it.each([
    [
      "overlapping off spans",
      [
        { start: "13:00", end: "14:00", pace: "off" },
        { start: "13:30", end: "16:00", pace: "off" },
      ],
      at(13, 10),
      at(16, 0),
    ],
    [
      "contiguous off spans across midnight",
      [
        { start: "22:00", end: "00:00", pace: "off" },
        { start: "00:00", end: "07:00", pace: "off" },
      ],
      at(23, 0),
      new Date(2026, 10, 20, 7, 0).getTime(),
    ],
  ] as const)("reads quiet to the end of %s", (_name, spans, now, endsAt) => {
    vi.setSystemTime(now);
    const { hours } = build({ spans: [...spans] });

    expect(hours.rest()).toEqual({ kind: "quiet", endsAt });
  });

  it("reads an all-day quiet with no end", () => {
    vi.setSystemTime(at(10, 0));
    const { hours } = build({ spans: [{ start: "00:00", end: "00:00", pace: "off" }] });

    expect(hours.rest()).toEqual({ kind: "quiet" });
  });
});

describe("subscribeRest", () => {
  it("notifies a Focus at each elapsed minute since it started, not at the clock's minute", () => {
    vi.setSystemTime(at(10, 0, 20));
    const { hours } = build({ rest: "focus_25", spans: [] });
    const cb = vi.fn();
    hours.subscribeRest(cb);

    vi.advanceTimersByTime(40_000);
    const atMinute = cb.mock.calls.length;
    vi.advanceTimersByTime(20_000);

    expect([atMinute, cb.mock.calls.length]).toEqual([0, 1]);
  });

  it("notifies at a Rest's end without a click", () => {
    vi.setSystemTime(at(21, 10, 30));
    const { hours } = build({ rest: "hour", spans: [] });
    const cb = vi.fn();
    hours.subscribeRest(cb);

    vi.advanceTimersByTime(3_599_999);
    const before = cb.mock.calls.length;
    vi.advanceTimersByTime(1);

    expect([before, cb.mock.calls.length, hours.rest()]).toEqual([0, 1, null]);
  });

  it.each([
    ["00:00", at(23, 59, 30)],
    ["08:00", at(7, 59, 30)],
  ])("notifies at %s, where the Rest list's rows change, with nothing else changing", (_clock, now) => {
    vi.setSystemTime(now);
    const { hours } = build({ spans: [] });
    const cb = vi.fn();
    hours.subscribeRest(cb);

    vi.advanceTimersByTime(30_000);

    expect(cb).toHaveBeenCalledTimes(1);
  });
});

describe("subscribeFocusEnded & wireFocusEnded", () => {
  it.each([
    ["focus_25", 25, 25 * 60_000, 5],
    ["focus_50", 50, 50 * 60_000, 10],
  ] as const)("emits %s natural expiry before dnd flips from true to false", (choice, plannedMinutes, durationMs, breakMinutes) => {
    vi.setSystemTime(at(10, 0, 0));
    const { hours } = build({ rest: choice, spans: [] });
    const log: string[] = [];
    const events: FocusEnded[] = [];
    hours.subscribeFocusEnded((event) => {
      log.push("focusEnded");
      events.push(event);
    });
    hours.dnd.subscribe((s) => {
      log.push(`dnd:${s.enabled}`);
    });

    vi.advanceTimersByTime(durationMs);

    expect(events).toEqual([
      {
        plannedMinutes,
        elapsedMinutes: plannedMinutes,
        endedEarly: false,
        focusStartedAt: at(10, 0),
        breakMinutes,
      },
    ]);
    expect(log).toEqual(["focusEnded", "dnd:false"]);
  });

  it.each([
    ["round down at 24:30", 24 * 60_000 + 30_000, 24],
    ["round at 18:20", 18 * 60_000 + 20_000, 18],
  ])("emits %s as endedEarly true on End now", (_label, elapsedMs, expectedMinutes) => {
    vi.setSystemTime(at(10, 0, 0));
    const { hours, restSettings } = build({ spans: [] });
    restSettings.start("focus_25");
    const events: FocusEnded[] = [];
    hours.subscribeFocusEnded((event) => events.push(event));

    vi.advanceTimersByTime(elapsedMs);
    restSettings.end();

    expect(events).toEqual([
      {
        plannedMinutes: 25,
        elapsedMinutes: expectedMinutes,
        endedEarly: true,
        focusStartedAt: at(10, 0),
        breakMinutes: 5,
      },
    ]);
  });

  it("ignores an already-expired Focus on startup, then emits when a newly started Focus ends", () => {
    const storage = memoryStorage<{ choice?: RestChoice; startedAt?: number; endsAt?: number }>();
    const pre = createRestSettings({ storage });
    vi.setSystemTime(at(9, 0, 0));
    pre.start("focus_25");
    vi.setSystemTime(at(10, 0, 0));

    const restSettings = createRestSettings({ storage });
    const hours = createWindowActiveHours({
      activeHoursSettings: createActiveHoursSettings({ storage: memoryStorage() }),
      basePaceSettings: createBasePaceSettings({ storage: memoryStorage() }),
      agentSettings: createAgentSettings({ storage: memoryStorage() }),
      proactiveGapSettings: createProactiveGapStore(memoryStorage()),
      restSettings,
    });
    allHours.push(hours);
    const events: FocusEnded[] = [];
    hours.subscribeFocusEnded((event) => events.push(event));

    expect(events).toEqual([]);

    restSettings.start("focus_25");
    vi.advanceTimersByTime(25 * 60_000);

    expect(events).toEqual([
      {
        plannedMinutes: 25,
        elapsedMinutes: 25,
        endedEarly: false,
        focusStartedAt: at(10, 0),
        breakMinutes: 5,
      },
    ]);
  });

  it.each([
    ["hour", 60 * 60_000],
    ["until_off", 60 * 60_000],
  ] as const)("emits nothing when Focus is replaced directly by %s, then emits when a subsequent Focus ends", (replacement, waitMs) => {
    vi.setSystemTime(at(10, 0, 0));
    const { hours, restSettings } = build({ rest: "focus_25", spans: [] });
    const events: FocusEnded[] = [];
    hours.subscribeFocusEnded((event) => events.push(event));

    vi.advanceTimersByTime(5 * 60_000);
    restSettings.start(replacement);
    vi.advanceTimersByTime(waitMs);
    restSettings.end();

    expect(events).toEqual([]);

    restSettings.start("focus_25");
    vi.advanceTimersByTime(10 * 60_000);
    restSettings.end();

    expect(events).toEqual([
      {
        plannedMinutes: 25,
        elapsedMinutes: 10,
        endedEarly: true,
        focusStartedAt: at(11, 5),
        breakMinutes: 5,
      },
    ]);
  });

  it("emits FocusEnded when dnd.get() reads past endsAt before the wake timer fires", () => {
    vi.setSystemTime(at(10, 0, 0));
    const { hours } = build({ rest: "focus_25", spans: [] });
    const events: FocusEnded[] = [];
    hours.subscribeFocusEnded((event) => events.push(event));

    vi.setSystemTime(at(10, 25, 0));

    expect(hours.dnd.get()).toEqual({ enabled: false });
    expect(events).toEqual([
      {
        plannedMinutes: 25,
        elapsedMinutes: 25,
        endedEarly: false,
        focusStartedAt: at(10, 0),
        breakMinutes: 5,
      },
    ]);
  });

  it("emits FocusEnded during an Active hours off span while dnd stays true", () => {
    vi.setSystemTime(at(13, 0, 0));
    const { hours, restSettings } = build({
      rest: "focus_25",
      spans: [{ start: "13:00", end: "15:00", pace: "off" }],
    });
    const events: FocusEnded[] = [];
    const dndEvents: boolean[] = [];
    hours.subscribeFocusEnded((event) => events.push(event));
    hours.dnd.subscribe((s) => dndEvents.push(s.enabled));

    vi.advanceTimersByTime(12 * 60_000);
    restSettings.end();

    expect(events).toEqual([
      {
        plannedMinutes: 25,
        elapsedMinutes: 12,
        endedEarly: true,
        focusStartedAt: at(13, 0),
        breakMinutes: 5,
      },
    ]);
    expect(dndEvents).toEqual([]);
    expect(hours.dnd.get()).toEqual({ enabled: true });
  });

  it("wireFocusEnded pushes focus.ended when a Focus ends and focus.break_ended when its break does", () => {
    vi.setSystemTime(at(10, 0, 0));
    const { hours, restSettings } = build({ spans: [] });
    restSettings.start("focus_25");
    const bus = createEventBus();
    const stop = wireFocusEnded({ bound: false, activeHours: hours, bus });

    vi.advanceTimersByTime(30 * 60_000);
    stop();

    expect(bus.pop()).toMatchObject({
      source: "focus_source",
      event_name: "focus.ended",
      dnd_override: true,
      payload: {
        planned_min: 25,
        elapsed_min: 25,
        ended_early: false,
        break_min: 5,
        focus_started_at: at(10, 0),
      },
    });
    expect(bus.pop()).toMatchObject({
      source: "focus_source",
      event_name: "focus.break_ended",
      dnd_override: true,
      payload: { planned_min: 25, expires_at: at(10, 31) },
    });
    expect(bus.pop()).toBeNull();
  });
});

describe("the break after a Focus", () => {
  function record(hours: WindowActiveHours) {
    const fired: (string | BreakEnded)[] = [];
    hours.subscribeFocusEnded(() => fired.push("focus ended"));
    hours.subscribeBreakEnded((event) => fired.push(event));
    return fired;
  }

  it("notifies each minute, holds nothing, and reports its end once", () => {
    vi.setSystemTime(at(10, 0, 20));
    const { hours, restSettings } = build({ spans: [] });
    restSettings.start("focus_25");
    const fired = record(hours);
    vi.advanceTimersByTime(25 * 60_000);
    const running = [hours.focusBreak(), hours.rest(), hours.dnd.get()];
    const notifiedAt: number[] = [];
    hours.subscribeRest(() => notifiedAt.push(Date.now()));

    vi.advanceTimersByTime(10 * 60_000);

    expect(running).toEqual([
      {
        choice: "focus_25",
        focusStartedAt: at(10, 0, 20),
        endsAt: at(10, 30, 20),
      },
      null,
      { enabled: false },
    ]);
    expect([notifiedAt, hours.focusBreak(), fired]).toEqual([
      [at(10, 26, 20), at(10, 27, 20), at(10, 28, 20), at(10, 29, 20), at(10, 30, 20)],
      null,
      [
        "focus ended",
        {
          choice: "focus_25",
          plannedMinutes: 25,
          endsAt: at(10, 30, 20),
        },
      ],
    ]);
  });

  it.each([
    ["subscribeFocusEnded", []],
    ["subscribeBreakEnded", [false, true]],
  ] as const)("a Focus started from a %s listener reports no false do-not-disturb off", (subscribe, expected) => {
    vi.setSystemTime(at(10, 0));
    const { hours, restSettings } = build({ rest: "focus_25", spans: [] });
    const reported: boolean[] = [];
    hours.dnd.subscribe((s) => reported.push(s.enabled));
    hours[subscribe](() => restSettings.start("focus_50"));

    vi.advanceTimersByTime(30 * 60_000);

    expect(reported).toEqual(expected);
  });

  it("a Focus ended at 30 s fires nothing and starts no break", () => {
    vi.setSystemTime(at(10, 0));
    const { hours, restSettings } = build({ rest: "focus_25", spans: [] });
    const fired = record(hours);

    vi.advanceTimersByTime(30_000);
    restSettings.end();
    const onBreak = hours.focusBreak();
    vi.advanceTimersByTime(10 * 60_000);

    expect([onBreak, fired]).toEqual([null, []]);
  });

  it("End now in the break ends it with no report", () => {
    vi.setSystemTime(at(10, 0));
    const { hours, restSettings } = build({ rest: "focus_25", spans: [] });
    const fired = record(hours);

    vi.advanceTimersByTime(27 * 60_000);
    const before = hours.focusBreak()?.endsAt;
    restSettings.end();
    const after = hours.focusBreak();
    vi.advanceTimersByTime(10 * 60_000);

    expect([before, after, fired]).toEqual([at(10, 30), null, ["focus ended"]]);
  });

  it("a window opened in the break shows it and reports its end", () => {
    const restStorage = memoryStorage<RestRecord>();
    createRestSettings({ storage: restStorage }).start("focus_25", { now: at(10, 0) });
    vi.setSystemTime(at(10, 27));
    const { hours } = build({ restStorage, spans: [] });
    const fired = record(hours);
    const shown = hours.focusBreak()?.endsAt;

    vi.advanceTimersByTime(3 * 60_000);

    expect([shown, fired]).toEqual([
      at(10, 30),
      [{ choice: "focus_25", plannedMinutes: 25, endsAt: at(10, 30) }],
    ]);
  });

  it.each([
    ["the Focus", 10, undefined, []],
    ["the break", 26, at(10, 30), ["focus ended"]],
  ])("a sleep from %s past the break fires nothing on waking", (_from, asleepAt, breakEndsAt, before) => {
    vi.setSystemTime(at(10, 0));
    const { hours } = build({ rest: "focus_25", spans: [] });
    const fired = record(hours);
    vi.advanceTimersByTime(asleepAt * 60_000);
    const asleepIn = hours.focusBreak()?.endsAt;

    vi.setSystemTime(at(10, 32));
    vi.advanceTimersByTime(60_000);

    expect([asleepIn, fired]).toEqual([breakEndsAt, before]);
  });
});
