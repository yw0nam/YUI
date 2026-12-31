import { describe, expect, it } from "vitest";
import type { PlayfulConfig } from "../../../config/validators/avatar/types";
import {
  createPlayfulGate,
  evaluatePlayfulGate,
  type PlayfulGateDeps,
  type PlayfulGateInput,
} from "./playful-gate";

const CONFIG: PlayfulConfig = {
  resist_cooldown_ms: 1_800_000,
  control_reaction_cooldown_ms: 1_800_000,
  look_away_cooldown_ms: 1_800_000,
  window_kick_cooldown_ms: 1_800_000,
  window_push_wait_min: [20, 40],
  window_push_idle_ms: 10_000,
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
    getConfig: () => state.config,
    now: () => state.now,
    ...overrides,
  };
  return { state, gate: createPlayfulGate(deps) };
}

const ALL_ACTIONS = ["step_aside", "turn-off", "rest", "reset"] as const;

describe("createPlayfulGate — resistance", () => {
  it("lists all four resistible actions whenever etiquette and cooldown hold", () => {
    const { gate } = setup();
    expect(gate.getResistibleActions("menu-1")).toEqual([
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
      expect(gate.markResisted("menu-1", "rest", state.now), name).toBe(false);
    }
    Object.assign(state, OPEN_STATE);
    expect(gate.getResistibleActions("menu-1")).toEqual(ALL_ACTIONS);
  });

  it("marks an action resisted once per session and excludes it from that session's list", () => {
    const { state, gate } = setup();
    expect(gate.markResisted("menu-1", "rest", 1_000)).toBe(true);
    state.now = 1_000 + 1_800_000;
    expect(gate.markResisted("menu-1", "rest", state.now)).toBe(false);
    expect(gate.getResistibleActions("menu-1", state.now)).toEqual([
      "step_aside",
      "turn-off",
      "reset",
    ]);
    expect(gate.markResisted("menu-2", "rest", state.now)).toBe(true);
  });

  it("holds resistance on cooldown and allows it again when the cooldown elapses", () => {
    const { state, gate } = setup();
    expect(gate.markResisted("menu-1", "rest", 1_000)).toBe(true);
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
    expect(gate.markResisted("menu-1", "step_aside", 1_000)).toBe(true);
    state.now = 1_099;
    expect(gate.markResisted("menu-1", "rest", state.now)).toBe(false);
    state.config = { ...CONFIG, resist_cooldown_ms: 50 };
    expect(gate.markResisted("menu-1", "rest", state.now)).toBe(true);
  });
});

describe("createPlayfulGate — etiquetteAllows", () => {
  it("allows the Quit take while the resist cooldown has not elapsed", () => {
    const { state, gate } = setup();
    expect(gate.markResisted("menu-1", "rest", 1_000)).toBe(true);
    state.now = 1_000 + 1_800_000 - 1;
    expect(gate.etiquetteAllows()).toBe(true);
  });

  it.each<[string, Partial<GateState>]>([
    ["playfulEnabled", { playfulEnabled: false }],
    ["reducedMotion", { reducedMotion: true }],
    ["dnd", { dnd: true }],
    ["stepAside", { stepAside: true }],
    ["presenting", { presenting: true }],
    ["fullscreen", { fullscreen: true }],
    ["excluded app", { frontmostApp: "Blender", excluded: ["blender"] }],
  ])("blocks the Quit take when %s is not allowed, and allows the clear case", (_name, patch) => {
    const { state, gate } = setup();
    Object.assign(state, OPEN_STATE, patch);

    expect(gate.etiquetteAllows()).toBe(false);
    Object.assign(state, OPEN_STATE);
    expect(gate.etiquetteAllows()).toBe(true);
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
});

describe("createPlayfulGate — look-away", () => {
  it("allows one look-away per cooldown, apart from resistance and control reactions", () => {
    const { state, gate } = setup();
    state.config = {
      ...CONFIG,
      resist_cooldown_ms: 30,
      control_reaction_cooldown_ms: 20,
      look_away_cooldown_ms: 10,
    };

    expect(gate.canLookAway(1_000)).toBe(true);
    gate.markLookAway(1_000);
    expect(gate.canLookAway(1_009)).toBe(false);
    expect(gate.canLookAway(1_010)).toBe(true);
    gate.markResisted("menu-1", "rest", 1_000);
    gate.markControlReaction("voice_muted", 1_000);
    expect(gate.canLookAway(1_010)).toBe(true);
    gate.markLookAway(1_011);
    expect(gate.canLookAway(1_020)).toBe(false);
    expect(gate.canEmitControlReaction("voice_muted", 1_020)).toBe(true);
    expect(gate.getResistibleActions("menu-2", 1_029)).toEqual([]);
    expect(gate.getResistibleActions("menu-2", 1_030)).toEqual(ALL_ACTIONS);
  });

  it.each<[string, Partial<GateState>]>([
    ["playfulEnabled", { playfulEnabled: false }],
    ["reducedMotion", { reducedMotion: true }],
    ["dnd", { dnd: true }],
    ["stepAside", { stepAside: true }],
    ["presenting", { presenting: true }],
    ["fullscreen", { fullscreen: true }],
    ["excluded app", { frontmostApp: "Blender", excluded: ["blender"] }],
  ])("blocks the look-away when %s is not allowed, and allows the clear case", (_name, patch) => {
    const { state, gate } = setup();
    Object.assign(state, OPEN_STATE, patch);

    expect(gate.canLookAway()).toBe(false);
    Object.assign(state, OPEN_STATE);
    expect(gate.canLookAway()).toBe(true);
  });
});

describe("createPlayfulGate — window kick", () => {
  it("allows one window kick per cooldown, apart from resistance, control reactions and look-away", () => {
    const { state, gate } = setup();
    state.config = {
      ...CONFIG,
      resist_cooldown_ms: 30,
      control_reaction_cooldown_ms: 20,
      look_away_cooldown_ms: 10,
      window_kick_cooldown_ms: 40,
    };

    expect(gate.canKickWindow(1_000)).toBe(true);
    gate.markWindowKick(1_000);
    expect(gate.canKickWindow(1_039)).toBe(false);
    expect(gate.canKickWindow(1_040)).toBe(true);
    gate.markResisted("menu-1", "rest", 1_000);
    gate.markControlReaction("voice_muted", 1_000);
    gate.markLookAway(1_000);
    expect(gate.canKickWindow(1_040)).toBe(true);
    gate.markWindowKick(1_040);
    expect(gate.canKickWindow(1_079)).toBe(false);
    expect(gate.canKickWindow(1_080)).toBe(true);
    expect(gate.canLookAway(1_010)).toBe(true);
    expect(gate.getResistibleActions("menu-2", 1_030)).toEqual(ALL_ACTIONS);
    expect(gate.canEmitControlReaction("voice_muted", 1_020)).toBe(true);
  });
});
