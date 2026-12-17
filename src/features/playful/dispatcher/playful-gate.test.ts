import { describe, expect, it } from "vitest";
import type { PlayfulConfig } from "../../../config/validators/avatar/types";
import type { Attitude } from "../../../contract/types";
import type { MoodEmotion } from "../../../settings/mood/mood-store";
import {
  createPlayfulGate,
  evaluatePlayfulEtiquette,
  evaluatePlayfulGate,
  type PlayfulGateDeps,
  type PlayfulGateInput,
} from "./playful-gate";

const CONFIG: PlayfulConfig = {
  resist_cooldown_ms: 1_800_000,
  control_reaction_cooldown_ms: 1_800_000,
};

function gateInput(overrides: Partial<PlayfulGateInput> = {}): PlayfulGateInput {
  return {
    playfulEnabled: true,
    reducedMotion: false,
    dnd: false,
    stepAside: false,
    presenting: false,
    fullscreen: false,
    excludedAppsIncludesFrontmost: false,
    cooldownElapsed: true,
    mood: "angry",
    attitude: "neutral",
    ...overrides,
  };
}

describe("evaluatePlayfulGate", () => {
  it.each([
    ["playfulEnabled", false],
    ["reducedMotion", true],
    ["dnd", true],
    ["stepAside", true],
    ["presenting", true],
    ["fullscreen", true],
    ["excludedAppsIncludesFrontmost", true],
    ["cooldownElapsed", false],
  ] as const)("blocks when %s is %s, and allows the clear case", (field, value) => {
    expect(evaluatePlayfulGate({ ...gateInput(), [field]: value })).toBe(false);
    expect(evaluatePlayfulGate(gateInput())).toBe(true);
  });

  it.each<[MoodEmotion | null, Attitude, boolean]>([
    ["angry", "neutral", true],
    ["sad", "neutral", true],
    ["embarrassed", "neutral", true],
    ["happy", "close", true],
    ["happy", "warm", false],
    ["happy", "neutral", false],
    ["relaxed", "close", false],
    ["sleepy", "close", false],
    [null, "cold", true],
    [null, "hostile", true],
    [null, "neutral", false],
    [null, "warm", false],
    ["relaxed", "neutral", false],
  ])("mood %s with attitude %s => %s", (mood, attitude, expected) => {
    expect(evaluatePlayfulGate(gateInput({ mood, attitude }))).toBe(expected);
  });
});

describe("evaluatePlayfulEtiquette", () => {
  it("allows a neutral Mood and Attitude when etiquette holds", () => {
    expect(evaluatePlayfulEtiquette(gateInput({ mood: null, attitude: "neutral" }))).toBe(true);
    expect(evaluatePlayfulEtiquette(gateInput({ mood: "relaxed", attitude: "warm" }))).toBe(true);
  });

  it.each([
    ["playfulEnabled", false],
    ["reducedMotion", true],
    ["dnd", true],
    ["stepAside", true],
    ["presenting", true],
    ["fullscreen", true],
    ["excludedAppsIncludesFrontmost", true],
    ["cooldownElapsed", false],
  ] as const)("blocks when %s is %s, even with an angry Mood", (field, value) => {
    expect(evaluatePlayfulEtiquette({ ...gateInput({ mood: "angry" }), [field]: value })).toBe(
      false,
    );
    expect(evaluatePlayfulEtiquette(gateInput({ mood: "angry" }))).toBe(true);
  });
});

interface GateState {
  playfulEnabled: boolean;
  reducedMotion: boolean;
  dnd: boolean;
  stepAside: boolean;
  presenting: boolean;
  fullscreen: boolean;
  frontmostApp: string;
  excluded: string[];
  mood: MoodEmotion | null;
  relationsEnabled: boolean;
  relationValue: number;
  config: PlayfulConfig;
  now: number;
}

const OPEN_STATE: Partial<GateState> = {
  playfulEnabled: true,
  reducedMotion: false,
  dnd: false,
  stepAside: false,
  presenting: false,
  fullscreen: false,
  frontmostApp: "Cursor",
  excluded: [],
};

function setup(overrides: Partial<PlayfulGateDeps> = {}) {
  const state: GateState = {
    playfulEnabled: true,
    reducedMotion: false,
    dnd: false,
    stepAside: false,
    presenting: false,
    fullscreen: false,
    frontmostApp: "Cursor",
    excluded: [],
    mood: "angry",
    relationsEnabled: true,
    relationValue: 0,
    config: CONFIG,
    now: 1_000,
  };
  const deps: PlayfulGateDeps = {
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
              floor_at: state.now + 60_000,
            },
    },
    relationsSwitch: { get: () => ({ enabled: state.relationsEnabled }) },
    relationsStore: {
      current: () => ({ user: { value: state.relationValue, updated_at: 0, log: [] } }),
    },
    getConfig: () => state.config,
    now: () => state.now,
    ...overrides,
  };
  return { state, gate: createPlayfulGate(deps) };
}

const ALL_ACTIONS = ["quit", "step_aside", "turn-off", "rest", "reset"] as const;

describe("createPlayfulGate — resistance", () => {
  it("lists all five resistible actions while the gate allows", () => {
    const { gate } = setup();
    expect(gate.getResistibleActions("menu-1")).toEqual([
      "quit",
      "step_aside",
      "turn-off",
      "rest",
      "reset",
    ]);
  });

  it("blocks resistance on every etiquette and global blocker", () => {
    const { state, gate } = setup();
    expect(gate.getResistibleActions("menu-1")).toEqual(ALL_ACTIONS);
    const blockers: Array<[string, Partial<GateState>]> = [
      ["playfulEnabled", { playfulEnabled: false }],
      ["reducedMotion", { reducedMotion: true }],
      ["dnd", { dnd: true }],
      ["stepAside", { stepAside: true }],
      ["presenting", { presenting: true }],
      ["fullscreen", { fullscreen: true }],
      ["excluded app", { frontmostApp: "Blender", excluded: ["blender"] }],
    ];
    for (const [name, patch] of blockers) {
      Object.assign(state, OPEN_STATE, patch);
      expect(gate.getResistibleActions("menu-1"), name).toEqual([]);
      expect(gate.markResisted("menu-1", "quit", state.now), name).toBe(false);
    }
    Object.assign(state, OPEN_STATE);
    expect(gate.getResistibleActions("menu-1")).toEqual(ALL_ACTIONS);
  });

  it("marks an action resisted once per session and excludes it from that session's list", () => {
    const { state, gate } = setup();
    expect(gate.markResisted("menu-1", "quit", 1_000)).toBe(true);
    state.now = 1_000 + 1_800_000;
    expect(gate.markResisted("menu-1", "quit", state.now)).toBe(false);
    expect(gate.getResistibleActions("menu-1", state.now)).toEqual([
      "step_aside",
      "turn-off",
      "rest",
      "reset",
    ]);
    expect(gate.markResisted("menu-2", "quit", state.now)).toBe(true);
  });

  it("holds resistance on cooldown and allows it again when the cooldown elapses", () => {
    const { state, gate } = setup();
    expect(gate.markResisted("menu-1", "quit", 1_000)).toBe(true);
    state.now = 1_000 + 1_800_000 - 1;
    expect(gate.getResistibleActions("menu-2", state.now)).toEqual([]);
    expect(gate.markResisted("menu-2", "step_aside", state.now)).toBe(false);
    state.now = 1_000 + 1_800_000;
    expect(gate.getResistibleActions("menu-2", state.now)).toEqual(ALL_ACTIONS);
    expect(gate.markResisted("menu-2", "step_aside", state.now)).toBe(true);
  });

  it("reads the resist cooldown from config on each call", () => {
    const { state, gate } = setup();
    state.config = { ...CONFIG, resist_cooldown_ms: 100 };
    expect(gate.markResisted("menu-1", "quit", 1_000)).toBe(true);
    state.now = 1_099;
    expect(gate.markResisted("menu-1", "rest", state.now)).toBe(false);
    state.config = { ...CONFIG, resist_cooldown_ms: 50 };
    expect(gate.markResisted("menu-1", "rest", state.now)).toBe(true);
  });

  it("takes the attitude from the relations switch and the Relation toward the user", () => {
    const { state, gate } = setup();
    state.mood = "happy";
    state.relationValue = 12;
    expect(gate.getResistibleActions("menu-1")).toEqual(ALL_ACTIONS);
    // Value 5 reads as Attitude "warm" (Closeness "closer"), which does not resist.
    state.relationValue = 5;
    expect(gate.getResistibleActions("menu-1")).toEqual([]);
    state.relationValue = 12;
    state.relationsEnabled = false;
    expect(gate.getResistibleActions("menu-1")).toEqual([]);
    state.relationsEnabled = true;
    state.mood = null;
    state.relationValue = -4;
    expect(gate.getResistibleActions("menu-1")).toEqual(ALL_ACTIONS);
    state.relationValue = 0;
    expect(gate.getResistibleActions("menu-1")).toEqual([]);
    state.mood = "sad";
    expect(gate.getResistibleActions("menu-1")).toEqual(ALL_ACTIONS);
  });
});

describe("createPlayfulGate — control reactions", () => {
  it("allows one emission per control kind per cooldown", () => {
    const { state, gate } = setup();
    expect(gate.canEmitControlReaction("voice_muted", 1_000)).toBe(true);
    gate.markControlReaction("voice_muted", 1_000);
    expect(gate.canEmitControlReaction("voice_muted", 1_000 + 1_800_000 - 1)).toBe(false);
    expect(gate.canEmitControlReaction("pace_less", 1_000)).toBe(true);
    expect(gate.canEmitControlReaction("voice_muted", 1_000 + 1_800_000)).toBe(true);
    state.config = { ...CONFIG, control_reaction_cooldown_ms: 10 };
    gate.markControlReaction("click_through", 1_000);
    expect(gate.canEmitControlReaction("click_through", 1_009)).toBe(false);
    expect(gate.canEmitControlReaction("click_through", 1_010)).toBe(true);
    state.dnd = true;
    expect(gate.canEmitControlReaction("body_swapped", 1_000)).toBe(false);
  });

  it("lets control reactions fire under a neutral Mood and Attitude", () => {
    const { state, gate } = setup();
    state.mood = null;
    state.relationValue = 0;
    expect(gate.getResistibleActions("menu-1")).toEqual([]);
    expect(gate.canEmitControlReaction("voice_muted", 1_000)).toBe(true);
    state.mood = "relaxed";
    expect(gate.getResistibleActions("menu-1")).toEqual([]);
    expect(gate.canEmitControlReaction("pace_less", 1_000)).toBe(true);
  });
});
