// @vitest-environment jsdom
/** Tests for src/app/stage/wire-focus-chair.ts with the real event bus, gaze holder and Focus chair rule. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEventBus } from "../../dispatcher/core/event-bus";
import type { ArmchairEvent, Renderer } from "../../renderer";
import { wireFocusChair } from "./wire-focus-chair";
import { wireGaze } from "./wire-stage";

const teardowns: Array<() => void> = [];
const register = (teardown: () => void) => {
  teardowns.push(teardown);
};

function wire(kind: "ambient" | "oneshot" = "ambient") {
  const bus = createEventBus();
  const listeners = new Set<(event: ArmchairEvent) => void>();
  const asked: unknown[] = [];
  let gazeOn = true;
  const gaze = wireGaze({
    renderer: {
      setGazeEnabled: (enabled) => {
        gazeOn = enabled;
      },
      setGazeCursor() {},
      setReducedMotion() {},
    },
    gazeSettings: { get: () => ({ enabled: true }), subscribe: () => () => {} },
    cursor: { subscribe: () => () => {} },
    register,
  });
  wireFocusChair({
    activeHours: { isFocusOn: () => true },
    availability: {
      isStanding: () => true,
      isInTurnBodyFree: () => true,
      isConversationFree: () => true,
    },
    renderer: {
      setArmchair: (presentation) => asked.push(presentation?.rest ?? null),
      onArmchair(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      getCurrentMotion: () => ({ kind }) as ReturnType<Renderer["getCurrentMotion"]>,
    },
    stage: new EventTarget(),
    voice: { onUtteranceStart: () => () => {} },
    bus,
    gaze,
    isEntranceRunning: () => false,
    register,
  });
  return {
    asked,
    gazeOn: () => gazeOn,
    pushed: () => bus.snapshot().map((env) => env.event_name),
    emit(event: ArmchairEvent) {
      for (const listener of listeners) listener(event);
    },
  };
}

describe("wireFocusChair", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    for (const teardown of teardowns.splice(0)) teardown();
    vi.useRealTimers();
  });

  it("reports the sit and the leave on the bus, and holds the gaze while she dozes", () => {
    const w = wire();
    vi.advanceTimersByTime(1_750);
    const beforeSat = w.pushed();
    w.emit("sat");
    vi.advanceTimersByTime(2 * 60_000);
    const dozing = [w.asked.at(-1), w.gazeOn()];
    w.emit("left");

    expect(beforeSat).toEqual([]);
    expect(dozing).toEqual(["light_doze", false]);
    expect(w.pushed()).toEqual(["avatar.armchair_sit", "avatar.armchair_leave"]);
    expect(w.gazeOn()).toBe(true);
  });

  it("keeps her standing while a clip that is not ambient plays", () => {
    const w = wire("oneshot");
    vi.advanceTimersByTime(60_000);

    expect(w.asked).toEqual([]);
  });
});
