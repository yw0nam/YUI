import { describe, expect, it } from "vitest";
import type { Attitude } from "../../../contract/types";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { BasePace } from "../../../settings/active-hours/base-pace-settings";
import type { MoodEmotion } from "../../../settings/mood/mood-store";
import { type ControlReactionsDeps, createControlReactions } from "./control-reactions";
import type { ControlReactionKind } from "./playful-gate";

interface SetupOptions {
  allow?: boolean;
  speaker?: string;
  tts?: boolean;
  pace?: BasePace;
  clickThrough?: boolean;
  vrm?: string;
  mood?: MoodEmotion | null;
  attitude?: Attitude;
  now?: number;
}

function envelope(
  control: ControlReactionKind,
  value: string,
  ts: number,
  mood: MoodEmotion | null = "angry",
  attitude: Attitude = "hostile",
): BusEnvelope {
  return {
    source: "os_event_watcher",
    event_name: "proactive.ui_control_changed",
    ts,
    payload: { control, value, mood, attitude },
  };
}

function setup(opts: SetupOptions = {}) {
  const now = { value: opts.now ?? 5_000 };
  let mood: MoodEmotion | null = opts.mood === undefined ? "angry" : opts.mood;
  let attitude: Attitude = opts.attitude ?? "hostile";
  let allow = opts.allow ?? true;

  const pushes: BusEnvelope[] = [];
  const checks: Array<{ control: ControlReactionKind; at: number | undefined }> = [];
  const marks: Array<{ control: ControlReactionKind; at: number | undefined }> = [];
  const gate = {
    canEmitControlReaction(control: ControlReactionKind, at?: number): boolean {
      checks.push({ control, at });
      return allow;
    },
    markControlReaction(control: ControlReactionKind, at?: number): void {
      marks.push({ control, at });
    },
  };
  const bus = {
    push(env: BusEnvelope): boolean {
      pushes.push(env);
      return true;
    },
  };

  const speakerCallbacks = new Set<(active: { id: string }) => void>();
  let speaker = opts.speaker ?? "voice-a";
  const speakerSelection = {
    getActiveId: () => speaker,
    subscribe(cb: (active: { id: string }) => void) {
      speakerCallbacks.add(cb);
      return () => {
        speakerCallbacks.delete(cb);
      };
    },
  };
  const emitSpeaker = (id: string): void => {
    speaker = id;
    for (const cb of speakerCallbacks) cb({ id });
  };

  const ttsCallbacks = new Set<(state: { enabled: boolean }) => void>();
  let ttsEnabled = opts.tts ?? true;
  const ttsSettings = {
    get: () => ({ enabled: ttsEnabled }),
    subscribe(cb: (state: { enabled: boolean }) => void) {
      ttsCallbacks.add(cb);
      return () => {
        ttsCallbacks.delete(cb);
      };
    },
  };
  const emitTts = (enabled: boolean): void => {
    ttsEnabled = enabled;
    for (const cb of ttsCallbacks) cb({ enabled });
  };

  const paceCallbacks = new Set<(state: { pace: BasePace }) => void>();
  let pace = opts.pace ?? "normal";
  const basePaceSettings = {
    get: () => ({ pace }),
    subscribe(cb: (state: { pace: BasePace }) => void) {
      paceCallbacks.add(cb);
      return () => {
        paceCallbacks.delete(cb);
      };
    },
  };
  const emitPace = (next: BasePace): void => {
    pace = next;
    for (const cb of paceCallbacks) cb({ pace: next });
  };

  const clickCallbacks = new Set<(state: { enabled: boolean }) => void>();
  let clickThroughOn = opts.clickThrough ?? false;
  const clickThrough = {
    get: () => ({ enabled: clickThroughOn }),
    subscribe(cb: (state: { enabled: boolean }) => void) {
      clickCallbacks.add(cb);
      return () => {
        clickCallbacks.delete(cb);
      };
    },
  };
  const emitClickThrough = (enabled: boolean): void => {
    clickThroughOn = enabled;
    for (const cb of clickCallbacks) cb({ enabled });
  };

  const vrmCallbacks = new Set<(active: { id: string }) => void>();
  let vrm = opts.vrm ?? "body-a";
  const vrmSelection = {
    getActiveId: () => vrm,
    subscribe(cb: (active: { id: string }) => void) {
      vrmCallbacks.add(cb);
      return () => {
        vrmCallbacks.delete(cb);
      };
    },
  };
  const emitVrm = (id: string): void => {
    vrm = id;
    for (const cb of vrmCallbacks) cb({ id });
  };

  const stopCallbacks = new Set<() => void>();
  const onStopTurns = (cb: () => void): (() => void) => {
    stopCallbacks.add(cb);
    return () => {
      stopCallbacks.delete(cb);
    };
  };
  const pressStop = (): void => {
    for (const cb of stopCallbacks) cb();
  };

  const deps: ControlReactionsDeps = {
    playfulGate: gate,
    bus,
    speakerSelection,
    ttsSettings,
    basePaceSettings,
    clickThrough,
    vrmSelection,
    onStopTurns,
    mood: () => mood,
    attitude: () => attitude,
    now: () => now.value,
  };
  const reactions = createControlReactions(deps);

  return {
    reactions,
    pushes,
    checks,
    marks,
    now,
    emitSpeaker,
    emitTts,
    emitPace,
    emitClickThrough,
    emitVrm,
    pressStop,
    setAllow(next: boolean) {
      allow = next;
    },
    setMood(next: MoodEmotion | null) {
      mood = next;
    },
    setAttitude(next: Attitude) {
      attitude = next;
    },
    subscriberCounts: () => ({
      speaker: speakerCallbacks.size,
      tts: ttsCallbacks.size,
      pace: paceCallbacks.size,
      clickThrough: clickCallbacks.size,
      vrm: vrmCallbacks.size,
      stop: stopCallbacks.size,
    }),
  };
}

describe("createControlReactions", () => {
  it("emits voice_muted when the speaker clears or TTS turns off", () => {
    const h = setup();
    h.emitSpeaker("");
    h.emitTts(false);
    expect(h.pushes).toEqual([
      envelope("voice_muted", "muted", 5_000),
      envelope("voice_muted", "muted", 5_000),
    ]);

    h.emitSpeaker("");
    h.emitTts(false);
    h.emitTts(true);
    h.emitSpeaker("");
    expect(h.pushes).toHaveLength(2);
  });

  it("emits pace_less when the base pace turns low", () => {
    const h = setup();
    h.emitPace("low");
    h.emitPace("low");
    h.emitPace("high");
    h.emitPace("normal");
    expect(h.pushes).toEqual([envelope("pace_less", "low", 5_000)]);
    h.emitPace("low");
    expect(h.pushes).toEqual([
      envelope("pace_less", "low", 5_000),
      envelope("pace_less", "low", 5_000),
    ]);
  });

  it("emits click_through when click-through turns on", () => {
    const h = setup();
    h.emitClickThrough(true);
    h.emitClickThrough(true);
    h.emitClickThrough(false);
    expect(h.pushes).toEqual([envelope("click_through", "on", 5_000)]);
    h.emitClickThrough(true);
    expect(h.pushes).toHaveLength(2);
  });

  it("emits body_swapped when the active body id changes after the initial snapshot", () => {
    const h = setup({ vrm: "body-a" });
    h.emitVrm("body-a");
    expect(h.pushes).toEqual([]);
    h.emitVrm("body-b");
    h.emitVrm("body-b");
    expect(h.pushes).toEqual([envelope("body_swapped", "body-b", 5_000)]);
    h.emitVrm("body-c");
    expect(h.pushes).toEqual([
      envelope("body_swapped", "body-b", 5_000),
      envelope("body_swapped", "body-c", 5_000),
    ]);
  });

  it("emits speech_stopped on the explicit Stop callback with the current time", () => {
    const h = setup();
    h.now.value = 9_000;
    h.pressStop();
    expect(h.pushes).toEqual([envelope("speech_stopped", "stopped", 9_000)]);
  });

  it("checks and stamps the gate once per emission and stays silent when denied", () => {
    const h = setup({ allow: false });
    h.emitSpeaker("");
    expect(h.pushes).toEqual([]);
    expect(h.checks).toEqual([{ control: "voice_muted", at: 5_000 }]);
    expect(h.marks).toEqual([]);
    h.setAllow(true);
    h.emitSpeaker("voice-a");
    h.emitSpeaker("");
    expect(h.checks).toEqual([
      { control: "voice_muted", at: 5_000 },
      { control: "voice_muted", at: 5_000 },
    ]);
    expect(h.marks).toEqual([{ control: "voice_muted", at: 5_000 }]);
    expect(h.pushes).toEqual([envelope("voice_muted", "muted", 5_000)]);
  });

  it("reads mood and attitude when it emits", () => {
    const h = setup({ mood: "angry", attitude: "hostile" });
    h.emitClickThrough(true);
    h.setMood("happy");
    h.setAttitude("close");
    h.emitPace("low");
    expect(h.pushes).toEqual([
      envelope("click_through", "on", 5_000, "angry", "hostile"),
      envelope("pace_less", "low", 5_000, "happy", "close"),
    ]);
  });

  it("unsubscribes every store listener and the Stop callback on dispose", () => {
    const h = setup();
    h.pressStop();
    expect(h.pushes).toHaveLength(1);
    h.reactions.dispose();
    expect(h.subscriberCounts()).toEqual({
      speaker: 0,
      tts: 0,
      pace: 0,
      clickThrough: 0,
      vrm: 0,
      stop: 0,
    });
    h.emitSpeaker("");
    h.emitTts(false);
    h.emitPace("low");
    h.emitClickThrough(true);
    h.emitVrm("body-b");
    h.pressStop();
    expect(h.pushes).toHaveLength(1);
    expect(h.marks).toHaveLength(1);
  });
});
