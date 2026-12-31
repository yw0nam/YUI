// @vitest-environment jsdom
/** Tests for src/app/stage/wire-focus-chair.ts with the real event bus, gaze holder and Focus chair rule. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FillerTier } from "../../config/validators/filler";
import type { EmotionId } from "../../contract";
import { createEventBus } from "../../dispatcher/core/event-bus";
import type { ArmchairEvent, ArmchairPresentation } from "../../renderer";
import type { CustomEmotions } from "../../settings/voice/filler-emotions";
import { wireFocusChair } from "./wire-focus-chair";
import { wireGaze } from "./wire-stage";

const teardowns: Array<() => void> = [];
const register = (teardown: () => void) => {
  teardowns.push(teardown);
};

function wire(
  canStartMotion = true,
  emotions: Partial<Record<FillerTier, EmotionId>> = {
    wake_light: "surprised",
    wake_deep: "sleepy",
  },
  customEmotions: CustomEmotions = {},
  isToolsActive: () => boolean = () => false,
) {
  const bus = createEventBus();
  const listeners = new Set<(event: ArmchairEvent) => void>();
  const asked: unknown[] = [];
  const presentations: (ArmchairPresentation | null)[] = [];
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
      canStartMotion: () => canStartMotion,
      isConversationFree: () => true,
    },
    renderer: {
      setArmchair: (presentation) => {
        asked.push(presentation?.rest ?? null);
        presentations.push(presentation);
      },
      onArmchair(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    getConfig: () => ({ filler: { emotions } }),
    fillerSettings: {
      get: () => ({
        enabled: true,
        language: "ja" as const,
        customPools: {},
        customEmotions,
      }),
    },
    stage: new EventTarget(),
    voice: {
      onUtteranceStart: () => () => {},
      talksInSleep: () => false,
      sleepTalk: () => Promise.resolve(),
    },
    onTurnAdmitted: () => () => {},
    bus,
    gaze,
    isEntranceRunning: () => false,
    isToolsActive,
    register,
  });
  return {
    asked,
    presentations,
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

  it("wakes her silently from the doze when tool panels are active", () => {
    let active = false;
    const w = wire(true, undefined, undefined, () => active);
    vi.advanceTimersByTime(1_750);
    w.emit("sat");
    vi.advanceTimersByTime(2 * 60_000);
    expect(w.asked.at(-1)).toBe("light_doze");
    active = true;
    vi.advanceTimersByTime(750);

    expect([w.asked.at(-1), w.presentations.at(-1)?.turnSinceDoze]).toEqual(["watch", true]);
  });

  it("keeps her standing while she cannot start a motion", () => {
    const w = wire(false);
    vi.advanceTimersByTime(60_000);

    expect(w.asked).toEqual([]);
  });

  it("puts the config's wake faces in the presentation, null for a missing entry", () => {
    const emotions: Partial<Record<FillerTier, EmotionId>> = {
      wake_light: "curious",
      wake_deep: "happy",
    };
    const w = wire(true, emotions);
    vi.advanceTimersByTime(1_750);
    const both = w.presentations.at(-1)?.wakeFaces;
    delete emotions.wake_deep;
    vi.advanceTimersByTime(250);
    const missing = w.presentations.at(-1)?.wakeFaces;

    expect([both, missing]).toEqual([
      { light: "curious", deep: "happy" },
      { light: "curious", deep: null },
    ]);
  });

  it.each<{
    name: string;
    custom: CustomEmotions;
    config: Partial<Record<FillerTier, EmotionId>>;
    want: { light: EmotionId | null; deep: EmotionId | null };
  }>([
    {
      name: "each wake slot takes her emotion over the config",
      custom: { wake_light: "happy", wake_deep: "curious" },
      config: { wake_light: "surprised", wake_deep: "sleepy" },
      want: { light: "happy", deep: "curious" },
    },
    {
      name: "a stored none wakes with no face",
      custom: { wake_light: "none", wake_deep: "none" },
      config: { wake_light: "surprised", wake_deep: "sleepy" },
      want: { light: null, deep: null },
    },
  ])("$name", ({ custom, config, want }) => {
    const w = wire(true, config, custom);
    vi.advanceTimersByTime(1_750);

    expect(w.presentations.at(-1)?.wakeFaces).toEqual(want);
  });
});
