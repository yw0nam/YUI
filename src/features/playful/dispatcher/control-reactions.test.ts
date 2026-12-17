import { describe, expect, it } from "vitest";
import type { Attitude } from "../../../contract/types";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { SelectionChangeCause } from "../../../io/assets/selection-store";
import { createVrmSelection } from "../../../io/assets/vrm-selection";
import { createSpeakerSelection } from "../../../io/voice/voices/speaker-selection";
import type { BasePace } from "../../../settings/active-hours/base-pace-settings";
import type { MoodEmotion } from "../../../settings/mood/mood-store";
import type { Relations } from "../../../settings/relations/relations-store";
import { userAttitude } from "../../../settings/relations/user-closeness";
import { type ControlReactionsDeps, createControlReactions } from "./control-reactions";
import { type ControlReactionKind, createPlayfulGate } from "./playful-gate";

const COOLDOWN_MS = 1_800_000;

interface SetupOptions {
  speaker?: string;
  tts?: boolean;
  pace?: BasePace;
  clickThrough?: boolean;
  vrm?: string;
  mood?: MoodEmotion | null;
  relationValue?: number;
  relationsEnabled?: boolean;
  now?: number;
  speakerSelection?: ControlReactionsDeps["speakerSelection"];
  vrmSelection?: ControlReactionsDeps["vrmSelection"];
}

function envelope(
  control: ControlReactionKind,
  value: string,
  ts: number,
  mood: MoodEmotion | null = null,
  attitude: Attitude = "neutral",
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
  let pushResult = true;
  const pushes: BusEnvelope[] = [];
  const bus = {
    push(env: BusEnvelope): boolean {
      pushes.push(env);
      return pushResult;
    },
  };

  const state = {
    playfulEnabled: true,
    reducedMotion: false,
    dnd: false,
    stepAside: false,
    presenting: false,
    fullscreen: false,
    frontmostApp: "Cursor",
    excluded: [] as string[],
    mood: (opts.mood === undefined ? null : opts.mood) as MoodEmotion | null,
    relationsEnabled: opts.relationsEnabled ?? true,
    relationValue: opts.relationValue ?? 0,
  };

  const relationCurrent = (): Readonly<Relations> =>
    state.relationValue === 0
      ? {}
      : { user: { value: state.relationValue, updated_at: 0, log: [] } };
  const relationsSwitch = { get: () => ({ enabled: state.relationsEnabled }) };
  const relationSources = () => ({
    relations: { current: relationCurrent },
    relationsSwitch,
  });

  const playfulGate = createPlayfulGate({
    playfulEnabled: () => state.playfulEnabled,
    reducedMotion: () => state.reducedMotion,
    dnd: () => state.dnd,
    stepAside: () => state.stepAside,
    presenting: () => state.presenting,
    fullscreen: () => state.fullscreen,
    frontmostApp: () => state.frontmostApp,
    excludedApps: {
      includes: (app) =>
        typeof app === "string" &&
        state.excluded.some((excluded) => excluded.toLowerCase() === app.trim().toLowerCase()),
    },
    activeMood: {
      read: () =>
        state.mood === null
          ? null
          : {
              emotion_id: state.mood,
              band: "high",
              reason: "test",
              updated_at: 0,
              floor_at: now.value + 60_000,
            },
    },
    relationsSwitch,
    relationsStore: { current: relationCurrent },
    getConfig: () => ({
      resist_cooldown_ms: COOLDOWN_MS,
      control_reaction_cooldown_ms: COOLDOWN_MS,
    }),
    now: () => now.value,
  });

  function selectionFake(initial: string) {
    const callbacks = new Set<(active: { id: string }, cause: SelectionChangeCause) => void>();
    let active = initial;
    return {
      seam: {
        getActiveId: () => active,
        subscribe(cb: (value: { id: string }, cause: SelectionChangeCause) => void) {
          callbacks.add(cb);
          return () => {
            callbacks.delete(cb);
          };
        },
      },
      emit(id: string, cause: SelectionChangeCause = "select") {
        active = id;
        for (const cb of callbacks) cb({ id }, cause);
      },
      count: () => callbacks.size,
    };
  }

  const speakerFake = opts.speakerSelection ? null : selectionFake(opts.speaker ?? "voice-a");
  const speakerSelection = opts.speakerSelection ?? speakerFake!.seam;
  const emitSpeaker = (id: string, cause: SelectionChangeCause = "select"): void => {
    speakerFake?.emit(id, cause);
  };

  const vrmFake = opts.vrmSelection ? null : selectionFake(opts.vrm ?? "body-a");
  const vrmSelection = opts.vrmSelection ?? vrmFake!.seam;
  const emitVrm = (id: string, cause: SelectionChangeCause = "select"): void => {
    vrmFake?.emit(id, cause);
  };

  const ttsCallbacks = new Set<(value: { enabled: boolean }) => void>();
  let ttsEnabled = opts.tts ?? true;
  const ttsSettings = {
    get: () => ({ enabled: ttsEnabled }),
    subscribe(cb: (value: { enabled: boolean }) => void) {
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

  const paceCallbacks = new Set<(value: { pace: BasePace }) => void>();
  let pace = opts.pace ?? "normal";
  const basePaceSettings = {
    get: () => ({ pace }),
    subscribe(cb: (value: { pace: BasePace }) => void) {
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

  const clickCallbacks = new Set<(value: { enabled: boolean }) => void>();
  let clickThroughOn = opts.clickThrough ?? false;
  const clickThrough = {
    get: () => ({ enabled: clickThroughOn }),
    subscribe(cb: (value: { enabled: boolean }) => void) {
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

  const stopCallbacks = new Set<() => void>();
  const onExplicitStop = (cb: () => void): (() => void) => {
    stopCallbacks.add(cb);
    return () => {
      stopCallbacks.delete(cb);
    };
  };
  const pressStop = (): void => {
    for (const cb of stopCallbacks) cb();
  };

  const deps: ControlReactionsDeps = {
    playfulGate,
    bus,
    speakerSelection,
    ttsSettings,
    basePaceSettings,
    clickThrough,
    vrmSelection,
    onExplicitStop,
    mood: () => state.mood,
    attitude: () => userAttitude(relationSources()),
    now: () => now.value,
  };
  const reactions = createControlReactions(deps);

  return {
    reactions,
    state,
    now,
    pushes,
    setPushResult(result: boolean) {
      pushResult = result;
    },
    emitSpeaker,
    emitTts,
    emitPace,
    emitClickThrough,
    emitVrm,
    pressStop,
    subscriberCounts: () => ({
      speaker: speakerFake?.count() ?? 0,
      tts: ttsCallbacks.size,
      pace: paceCallbacks.size,
      clickThrough: clickCallbacks.size,
      vrm: vrmFake?.count() ?? 0,
      stop: stopCallbacks.size,
    }),
  };
}

describe("createControlReactions", () => {
  it("emits voice_muted on an explicit TTS mute and holds the cooldown per control kind", () => {
    const h = setup();
    h.emitTts(false);
    expect(h.pushes).toEqual([envelope("voice_muted", "muted", 5_000)]);
    h.emitTts(false);
    h.emitTts(true);
    h.emitTts(false);
    expect(h.pushes).toHaveLength(1);
    h.now.value = 5_000 + COOLDOWN_MS - 1;
    h.emitTts(true);
    h.emitTts(false);
    expect(h.pushes).toHaveLength(1);
    h.now.value = 5_000 + COOLDOWN_MS;
    h.emitTts(true);
    h.emitTts(false);
    expect(h.pushes).toEqual([
      envelope("voice_muted", "muted", 5_000),
      envelope("voice_muted", "muted", 1_805_000),
    ]);
  });

  it("emits voice_muted when the speaker clears to empty on selection", () => {
    const h = setup({ speaker: "voice-a" });
    h.emitSpeaker("");
    h.emitSpeaker("");
    h.emitSpeaker("voice-b");
    h.emitSpeaker("");
    expect(h.pushes).toEqual([envelope("voice_muted", "muted", 5_000)]);
  });

  it("emits pace_less when the base pace turns low", () => {
    const h = setup();
    h.emitPace("low");
    h.emitPace("low");
    h.emitPace("high");
    h.emitPace("normal");
    expect(h.pushes).toEqual([envelope("pace_less", "low", 5_000)]);
    h.now.value = 5_000 + COOLDOWN_MS;
    h.emitPace("low");
    expect(h.pushes).toEqual([
      envelope("pace_less", "low", 5_000),
      envelope("pace_less", "low", 1_805_000),
    ]);
  });

  it("emits click_through when click-through turns on", () => {
    const h = setup();
    h.emitClickThrough(true);
    h.emitClickThrough(true);
    h.emitClickThrough(false);
    expect(h.pushes).toEqual([envelope("click_through", "on", 5_000)]);
    h.now.value = 5_000 + COOLDOWN_MS;
    h.emitClickThrough(true);
    expect(h.pushes).toEqual([
      envelope("click_through", "on", 5_000),
      envelope("click_through", "on", 1_805_000),
    ]);
  });

  it("emits body_swapped only on a selected or reloaded active body id change", () => {
    const h = setup({ vrm: "body-a" });
    h.emitVrm("body-b", "manifest");
    h.emitVrm("body-b", "select");
    expect(h.pushes).toEqual([]);
    h.emitVrm("body-c", "select");
    expect(h.pushes).toEqual([envelope("body_swapped", "body-c", 5_000)]);
    h.now.value = 5_000 + COOLDOWN_MS;
    h.emitVrm("body-d", "owner");
    h.emitVrm("body-e", "options");
    h.emitVrm("body-e", "select");
    expect(h.pushes).toHaveLength(1);
    h.emitVrm("body-f", "reload");
    expect(h.pushes).toEqual([
      envelope("body_swapped", "body-c", 5_000),
      envelope("body_swapped", "body-f", 1_805_000),
    ]);
  });

  it("emits speech_stopped on the explicit Stop callback with the current time", () => {
    const h = setup();
    h.now.value = 9_000;
    h.pressStop();
    expect(h.pushes).toEqual([envelope("speech_stopped", "stopped", 9_000)]);
  });

  it("emits control reactions under a neutral Mood and Attitude", () => {
    const h = setup({ mood: null, relationValue: 0 });
    h.emitClickThrough(true);
    h.emitPace("low");
    h.pressStop();
    expect(h.pushes).toEqual([
      envelope("click_through", "on", 5_000, null, "neutral"),
      envelope("pace_less", "low", 5_000, null, "neutral"),
      envelope("speech_stopped", "stopped", 5_000, null, "neutral"),
    ]);
  });

  it("pauses control reactions while an etiquette blocker holds", () => {
    const h = setup();
    h.state.dnd = true;
    h.pressStop();
    expect(h.pushes).toEqual([]);
    h.state.dnd = false;
    h.pressStop();
    expect(h.pushes).toEqual([envelope("speech_stopped", "stopped", 5_000)]);
  });

  it("does not consume the control-reaction cooldown when the bus drops the push", () => {
    const h = setup();
    h.setPushResult(false);
    h.pressStop();
    expect(h.pushes).toEqual([envelope("speech_stopped", "stopped", 5_000)]);
    h.setPushResult(true);
    h.pressStop();
    expect(h.pushes).toHaveLength(2);
    h.pressStop();
    expect(h.pushes).toHaveLength(2);
  });

  it("reads mood and attitude when it emits", () => {
    const h = setup({ mood: null, relationValue: 0 });
    h.emitClickThrough(true);
    h.state.mood = "happy";
    h.state.relationValue = 12;
    h.emitPace("low");
    expect(h.pushes).toEqual([
      envelope("click_through", "on", 5_000, null, "neutral"),
      envelope("pace_less", "low", 5_000, "happy", "close"),
    ]);
  });

  it("suppresses emissions while runSuppressed is active, keeps snapshots fresh and handles nesting", async () => {
    const h = setup();
    await h.reactions.runSuppressed(async () => {
      h.emitClickThrough(true);
      h.emitPace("low");
      await h.reactions.runSuppressed(() => {
        h.pressStop();
      });
      h.emitTts(false);
    });

    expect(h.pushes).toEqual([]);
    // The stores changed while suppressed, so the same state again is no new change.
    h.emitClickThrough(true);
    h.emitPace("low");
    h.emitTts(false);
    expect(h.pushes).toEqual([]);
    h.emitClickThrough(false);
    h.emitClickThrough(true);
    expect(h.pushes).toEqual([envelope("click_through", "on", 5_000)]);
  });

  it("works without the device-wide stores when bound windows omit them", () => {
    const deps: ControlReactionsDeps = {
      playfulGate: {
        canEmitControlReaction: () => true,
        markControlReaction: () => {},
      },
      bus: { push: () => true },
      speakerSelection: {
        getActiveId: () => "voice-a",
        subscribe: () => () => {},
      },
      clickThrough: {
        get: () => ({ enabled: false }),
        subscribe: () => () => {},
      },
      vrmSelection: {
        getActiveId: () => "body-a",
        subscribe: () => () => {},
      },
      onExplicitStop: () => () => {},
      mood: () => null,
      attitude: () => "neutral",
    };

    const reactions = createControlReactions(deps);

    expect(() => reactions.dispose()).not.toThrow();
  });

  it("unsubscribes every store listener and the explicit Stop callback on dispose", () => {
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
  });

  it("ignores manifest hydration of the body selection and emits body_swapped on select", () => {
    const vrmSelection = createVrmSelection({ defaultValue: "/vrms/AvatarSample_A.vrm" });
    const h = setup({ vrmSelection });
    expect(vrmSelection.getActiveId()).toBe("AvatarSample_A");

    vrmSelection.setManifest({
      available: [
        {
          id: "avatar_sample_a",
          label: "AvatarSample A",
          url: "/vrms/AvatarSample_A.vrm",
          source: "bundled",
        },
        { id: "carlotta", label: "Carlotta", url: "/vrms/Carlotta.vrm", source: "bundled" },
      ],
      defaultValue: "/vrms/AvatarSample_A.vrm",
    });
    expect(vrmSelection.getActiveId()).toBe("avatar_sample_a");
    expect(h.pushes).toEqual([]);

    vrmSelection.select("carlotta");
    expect(h.pushes).toEqual([envelope("body_swapped", "carlotta", 5_000)]);
  });

  it("ignores speaker manifest and owner changes and emits voice_muted on an explicit speaker mute", () => {
    const voiceA = { id: "voice-a", label: "Voice A", ref_url: "" };
    const none = { id: "", label: "None", ref_url: "" };
    const speakerSelection = createSpeakerSelection({
      available: [voiceA, none],
      defaultValue: "voice-a",
    });
    const h = setup({ speakerSelection });
    expect(speakerSelection.getActiveId()).toBe("voice-a");

    speakerSelection.setOwner({ provider: "fish" });
    expect(h.pushes).toEqual([]);
    speakerSelection.setManifest({ available: [], defaultValue: "" });
    expect(speakerSelection.getActiveId()).toBe("");
    speakerSelection.setManifest({ available: [voiceA, none], defaultValue: "voice-a" });
    expect(speakerSelection.getActiveId()).toBe("voice-a");
    expect(h.pushes).toEqual([]);

    speakerSelection.select("");
    expect(h.pushes).toEqual([envelope("voice_muted", "muted", 5_000)]);
  });
});
