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
import { createRestSettings } from "../../../settings/rest/rest-settings";
import { createPacerGapStore } from "../../../settings/settings-stores";
import { setLocale } from "../../../ui/i18n";
import { wireFocusEnded } from "../wire/wire-focus-ended";
import {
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

const handles: WindowActiveHours[] = [];

function build(opts: { spans?: Span[]; rest?: RestChoice; gapMs?: number; base?: BasePace } = {}) {
  const activeHoursSettings = createActiveHoursSettings({ storage: memoryStorage() });
  const basePaceSettings = createBasePaceSettings({ storage: memoryStorage() });
  const agentSettings = createAgentSettings({ storage: memoryStorage() });
  const pacerGapSettings = createPacerGapStore(memoryStorage());
  const restSettings = createRestSettings({ storage: memoryStorage() });
  if (opts.rest) restSettings.start(opts.rest);
  if (opts.gapMs !== undefined) pacerGapSettings.set(opts.gapMs);
  if (opts.spans) activeHoursSettings.setSpans(opts.spans);
  if (opts.base) basePaceSettings.setPace(opts.base);
  const handle = createWindowActiveHours({
    activeHoursSettings,
    basePaceSettings,
    agentSettings,
    pacerGapSettings,
    restSettings,
  });
  handle.setPersona(PERSONA);
  handles.push(handle);
  return {
    handle,
    activeHoursSettings,
    basePaceSettings,
    agentSettings,
    pacerGapSettings,
    restSettings,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  setLocale("en");
});

afterEach(() => {
  for (const handle of handles.splice(0)) handle.dispose();
  vi.useRealTimers();
});

describe("createWindowActiveHours", () => {
  it.each([
    [9, 1_800_000],
    [14, 600_000],
    [23, 300_000],
  ])("at %i:00 a 10-minute gap reads %i ms by Yui's card spans", (hour, expected) => {
    vi.setSystemTime(new Date(2026, 10, 19, hour, 0, 0));
    const { handle } = build({ gapMs: 600_000 });

    expect(handle.gapMs()).toBe(expected);
  });

  it.each([
    [9, 3],
    [14, 1],
    [23, 0.5],
  ])("at %i:00 the pace factor is %f by Yui's card spans", (hour, expected) => {
    vi.setSystemTime(new Date(2026, 10, 19, hour, 0, 0));
    const { handle } = build({ gapMs: 600_000 });

    expect(handle.paceFactor()).toBe(expected);
  });

  it("crossing 12:00 fires subscribeGap once and the gap becomes 10 minutes", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 11, 59, 30));
    const { handle } = build({ gapMs: 600_000 });
    const cb = vi.fn();
    handle.subscribeGap(cb);
    expect(handle.gapMs()).toBe(1_800_000);

    vi.advanceTimersByTime(30_000);

    expect(cb).toHaveBeenCalledTimes(1);
    expect(handle.gapMs()).toBe(600_000);
  });

  it("an off span enables this pet window's do-not-disturb at 13:00 and clears it at 14:00", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 12, 59, 0));
    const { handle } = build({ spans: [{ start: "13:00", end: "14:00", pace: "off" }] });
    expect(handle.dnd.get()).toEqual({ enabled: false });
    const cb = vi.fn();
    handle.dnd.subscribe(cb);

    vi.advanceTimersByTime(60_000);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenNthCalledWith(1, { enabled: true });

    vi.advanceTimersByTime(3_600_000);
    expect(cb).toHaveBeenCalledTimes(2);
    expect(cb).toHaveBeenNthCalledWith(2, { enabled: false });
  });

  it("with Rest on, the off span's boundaries notify nothing", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 12, 59, 0));
    const { handle } = build({
      rest: "until_off",
      spans: [{ start: "13:00", end: "14:00", pace: "off" }],
    });
    const cb = vi.fn();
    handle.dnd.subscribe(cb);
    expect(handle.dnd.get()).toEqual({ enabled: true });

    vi.advanceTimersByTime(60_000 + 3_600_000);

    expect(handle.dnd.get()).toEqual({ enabled: true });
    expect(cb).not.toHaveBeenCalled();
  });

  it("edited spans override the card, and reset() returns to the card's spans with a notification", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0, 0));
    const { handle, activeHoursSettings } = build({ gapMs: 600_000 });
    const cb = vi.fn();
    handle.subscribeGap(cb);
    expect(handle.gapMs()).toBe(1_800_000);

    activeHoursSettings.setSpans([{ start: "08:00", end: "12:00", pace: "high" }]);
    expect(handle.gapMs()).toBe(300_000);

    activeHoursSettings.reset();
    expect(handle.gapMs()).toBe(1_800_000);
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it("two pet windows with different spans pace independently at the same time", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0, 0));
    const a = build({ gapMs: 600_000, spans: [{ start: "08:00", end: "12:00", pace: "high" }] });
    const b = build({ gapMs: 600_000, spans: [{ start: "08:00", end: "12:00", pace: "low" }] });

    expect(a.handle.gapMs()).toBe(300_000);
    expect(b.handle.gapMs()).toBe(1_800_000);
  });

  it("a low base pace and the 23:00 span read a 1.5 factor and a 15-minute gap", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 23, 0, 0));
    const { handle } = build({ gapMs: 600_000, base: "low" });

    expect(handle.paceFactor()).toBe(1.5);
    expect(handle.gapMs()).toBe(900_000);
  });

  it("a base pace change fires subscribeGap once and rescales the gap", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 23, 0, 0));
    const { handle, basePaceSettings } = build({ gapMs: 600_000 });
    const cb = vi.fn();
    handle.subscribeGap(cb);
    expect(handle.gapMs()).toBe(300_000);

    basePaceSettings.setPace("low");

    expect(cb).toHaveBeenCalledTimes(1);
    expect(handle.gapMs()).toBe(900_000);
  });

  it("a gap store edit fires subscribeGap with the scaled value", () => {
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0, 0));
    const { handle, pacerGapSettings } = build({ gapMs: 600_000 });
    const cb = vi.fn();
    handle.subscribeGap(cb);

    pacerGapSettings.set(1_200_000);

    expect(cb).toHaveBeenCalledTimes(1);
    expect(handle.gapMs()).toBe(3_600_000);
  });
});

const at = (h: number, m: number, s = 0) => new Date(2026, 10, 19, h, m, s).getTime();

describe("rest()", () => {
  it("reads a Rest until its exact end, then null", () => {
    vi.setSystemTime(at(21, 10));
    const { handle } = build({ rest: "hour", spans: [] });

    expect([handle.rest(at(22, 9, 59) + 999), handle.rest(at(22, 10))]).toEqual([
      { kind: "rest", choice: "hour", startedAt: at(21, 10), endsAt: at(22, 10) },
      null,
    ]);
  });

  it("reads null past the end when a late timer has not fired yet", () => {
    vi.setSystemTime(at(21, 10));
    const { handle } = build({ rest: "hour", spans: [] });
    const running = handle.rest()?.choice;

    vi.setSystemTime(at(23, 0));

    expect([running, handle.rest(), handle.dnd.get()]).toEqual(["hour", null, { enabled: false }]);
  });

  it("reads quiet with the span's end once a Rest ends inside an off span", () => {
    vi.setSystemTime(at(13, 30));
    const { handle } = build({
      rest: "hour",
      spans: [{ start: "13:00", end: "15:00", pace: "off" }],
    });

    expect(handle.rest(at(14, 40))).toEqual({ kind: "quiet", endsAt: at(15, 0) });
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
    const { handle } = build({ spans: [...spans] });

    expect(handle.rest()).toEqual({ kind: "quiet", endsAt });
  });

  it("reads an all-day quiet with no end", () => {
    vi.setSystemTime(at(10, 0));
    const { handle } = build({ spans: [{ start: "00:00", end: "00:00", pace: "off" }] });

    expect(handle.rest()).toEqual({ kind: "quiet" });
  });
});

describe("subscribeRest", () => {
  it("notifies a Focus at each elapsed minute since it started, not at the clock's minute", () => {
    vi.setSystemTime(at(10, 0, 20));
    const { handle } = build({ rest: "focus_25", spans: [] });
    const cb = vi.fn();
    handle.subscribeRest(cb);

    vi.advanceTimersByTime(40_000);
    const atMinute = cb.mock.calls.length;
    vi.advanceTimersByTime(20_000);

    expect([atMinute, cb.mock.calls.length]).toEqual([0, 1]);
  });

  it("notifies at a Rest's end without a click", () => {
    vi.setSystemTime(at(21, 10, 30));
    const { handle } = build({ rest: "hour", spans: [] });
    const cb = vi.fn();
    handle.subscribeRest(cb);

    vi.advanceTimersByTime(3_599_999);
    const before = cb.mock.calls.length;
    vi.advanceTimersByTime(1);

    expect([before, cb.mock.calls.length, handle.rest()]).toEqual([0, 1, null]);
  });

  it.each([
    ["00:00", at(23, 59, 30)],
    ["08:00", at(7, 59, 30)],
  ])("notifies at %s, where the Rest list's rows change, with nothing else changing", (_clock, now) => {
    vi.setSystemTime(now);
    const { handle } = build({ spans: [] });
    const cb = vi.fn();
    handle.subscribeRest(cb);

    vi.advanceTimersByTime(30_000);

    expect(cb).toHaveBeenCalledTimes(1);
  });
});

describe("subscribeFocusEnded & wireFocusEnded", () => {
  it.each([
    ["focus_25", 25, 25 * 60_000],
    ["focus_50", 50, 50 * 60_000],
  ] as const)("emits %s natural expiry before dnd flips from true to false", (choice, plannedMinutes, durationMs) => {
    vi.setSystemTime(at(10, 0, 0));
    const { handle } = build({ rest: choice, spans: [] });
    const log: string[] = [];
    const events: FocusEnded[] = [];
    handle.subscribeFocusEnded((event) => {
      log.push("focusEnded");
      events.push(event);
    });
    handle.dnd.subscribe((s) => {
      log.push(`dnd:${s.enabled}`);
    });

    vi.advanceTimersByTime(durationMs);

    expect(events).toEqual([{ plannedMinutes, elapsedMinutes: plannedMinutes, endedEarly: false }]);
    expect(log).toEqual(["focusEnded", "dnd:false"]);
  });

  it.each([
    ["round down at 24:30", 24 * 60_000 + 30_000, 24],
    ["round at 18:20", 18 * 60_000 + 20_000, 18],
  ])("emits %s as endedEarly true on End now", (_label, elapsedMs, expectedMinutes) => {
    vi.setSystemTime(at(10, 0, 0));
    const { handle, restSettings } = build({ rest: "focus_25", spans: [] });
    const events: FocusEnded[] = [];
    handle.subscribeFocusEnded((event) => events.push(event));

    vi.advanceTimersByTime(elapsedMs);
    restSettings.end();

    expect(events).toEqual([
      { plannedMinutes: 25, elapsedMinutes: expectedMinutes, endedEarly: true },
    ]);
  });

  it("ignores an already-expired Focus on startup, then emits when a newly started Focus ends", () => {
    const storage = memoryStorage<{ choice?: RestChoice; startedAt?: number; endsAt?: number }>();
    const pre = createRestSettings({ storage });
    vi.setSystemTime(at(9, 0, 0));
    pre.start("focus_25");
    vi.setSystemTime(at(10, 0, 0));

    const restSettings = createRestSettings({ storage });
    const handle = createWindowActiveHours({
      activeHoursSettings: createActiveHoursSettings({ storage: memoryStorage() }),
      basePaceSettings: createBasePaceSettings({ storage: memoryStorage() }),
      agentSettings: createAgentSettings({ storage: memoryStorage() }),
      pacerGapSettings: createPacerGapStore(memoryStorage()),
      restSettings,
    });
    handles.push(handle);
    const events: FocusEnded[] = [];
    handle.subscribeFocusEnded((event) => events.push(event));

    expect(events).toEqual([]);

    restSettings.start("focus_25");
    vi.advanceTimersByTime(25 * 60_000);

    expect(events).toEqual([{ plannedMinutes: 25, elapsedMinutes: 25, endedEarly: false }]);
  });

  it.each([
    ["hour", 60 * 60_000],
    ["until_off", 60 * 60_000],
  ] as const)("emits nothing when Focus is replaced directly by %s, then emits when a subsequent Focus ends", (replacement, waitMs) => {
    vi.setSystemTime(at(10, 0, 0));
    const { handle, restSettings } = build({ rest: "focus_25", spans: [] });
    const events: FocusEnded[] = [];
    handle.subscribeFocusEnded((event) => events.push(event));

    vi.advanceTimersByTime(5 * 60_000);
    restSettings.start(replacement);
    vi.advanceTimersByTime(waitMs);
    restSettings.end();

    expect(events).toEqual([]);

    restSettings.start("focus_25");
    vi.advanceTimersByTime(10 * 60_000);
    restSettings.end();

    expect(events).toEqual([{ plannedMinutes: 25, elapsedMinutes: 10, endedEarly: true }]);
  });

  it("emits FocusEnded when dnd.get() reads past endsAt before the wake timer fires", () => {
    vi.setSystemTime(at(10, 0, 0));
    const { handle } = build({ rest: "focus_25", spans: [] });
    const events: FocusEnded[] = [];
    handle.subscribeFocusEnded((event) => events.push(event));

    vi.setSystemTime(at(10, 25, 0));

    expect(handle.dnd.get()).toEqual({ enabled: false });
    expect(events).toEqual([{ plannedMinutes: 25, elapsedMinutes: 25, endedEarly: false }]);
  });

  it("emits FocusEnded during an Active hours off span while dnd stays true", () => {
    vi.setSystemTime(at(13, 0, 0));
    const { handle, restSettings } = build({
      rest: "focus_25",
      spans: [{ start: "13:00", end: "15:00", pace: "off" }],
    });
    const events: FocusEnded[] = [];
    const dndEvents: boolean[] = [];
    handle.subscribeFocusEnded((event) => events.push(event));
    handle.dnd.subscribe((s) => dndEvents.push(s.enabled));

    vi.advanceTimersByTime(12 * 60_000);
    restSettings.end();

    expect(events).toEqual([{ plannedMinutes: 25, elapsedMinutes: 12, endedEarly: true }]);
    expect(dndEvents).toEqual([]);
    expect(handle.dnd.get()).toEqual({ enabled: true });
  });

  it("wireFocusEnded pushes focus.ended onto the event bus when Focus ends", () => {
    vi.setSystemTime(at(10, 0, 0));
    const { handle } = build({ rest: "focus_25", spans: [] });
    const bus = createEventBus();
    const stop = wireFocusEnded({ activeHours: handle, bus });

    vi.advanceTimersByTime(25 * 60_000);
    stop();

    expect(bus.pop()).toMatchObject({
      source: "focus_source",
      event_name: "focus.ended",
      dnd_override: true,
      payload: { planned_min: 25, elapsed_min: 25, ended_early: false },
    });
    expect(bus.pop()).toBeNull();
  });
});
