/** Join probe: Focus chair, armchair, tool panel state and filler loop waking from the doze when panels show. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import shipped from "../../../../configs/motions.json";
import type { FillerTier } from "../../../config/validators/filler";
import type { MotionKind, MotionRegistry, ReactionMarkId } from "../../../contract";
import { createFillerLoop } from "../../../io/voice/filler/filler-loop";
import { emptyFillerPool } from "../../../io/voice/filler/filler-pool";
import { createArmchair } from "../../../renderer/armchair/armchair";
import { type ArmchairPresentation, CHAIR_CLIP } from "../../../renderer/armchair/presentation";
import type { ResolvedMotion } from "../../../renderer/motion/playback/motion-controller";
import type {
  MotionChangeEvent,
  MotionClaim,
  MotionPlayback,
} from "../../../renderer/motion/playback/motion-playback";
import { playedClipId, standingClipId } from "../../../renderer/tool-panels/presentation";
import {
  createToolPanelSequence,
  type SequenceCommand,
} from "../../../renderer/tool-panels/sequence";
import { createPanelState } from "../../tool-panels/dispatcher/panel-state";
import { createFocusChair } from "./focus-chair";

const registry = shipped as unknown as MotionRegistry;

/** Clip lengths in seconds: long enough that a 500 ms notice beat falls inside the doze-in clips. */
const DURATION: Record<string, number> = {
  chair_sit_down: 1,
  chair_watch_in: 1,
  chair_doze_in_01: 2,
  chair_doze_in_02: 2,
  chair_wake_01: 5,
  chair_wake_02: 3.7,
  chair_stand_up: 1,
  tool_sit_pull: 1.5,
  tool_sit_push: 1.4,
  tool_sit_solved: 6.2,
};

const SECONDS = 1_000;
const MINUTE = 60 * SECONDS;

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.useRealTimers();
});

/** Hips at the authoring model's height and an arm bent near the armrest, for the chair's scale and arm IK. */
function makeVrm(): VRM {
  const scene = new THREE.Group();
  const bones: Record<string, THREE.Object3D> = {};
  const add = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => {
    const bone = new THREE.Object3D();
    bone.position.set(x, y, z);
    parent.add(bone);
    bones[name] = bone;
    return bone;
  };
  add("hips", scene, 0, 0.8953759, 0);
  const upper = add("leftUpperArm", scene, 0.13, 0.78, -0.2);
  const lower = add("leftLowerArm", upper, 0.176, 0, 0);
  add("leftHand", lower, 0.176, 0, 0);
  upper.rotation.z = -1.2;
  lower.rotation.y = -0.9;
  return {
    scene,
    humanoid: { getNormalizedBoneNode: (name: string) => bones[name] ?? null },
  } as unknown as VRM;
}

function createFakeMotion(heldPosture: () => { admitted: ReadonlySet<string> } | null) {
  type Clip = { id: string; kind: MotionKind; transient: boolean };
  let current: Clip | null = { id: "idle", kind: "ambient", transient: false };
  let startedAt = Date.now();
  let endTimer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<(event: MotionChangeEvent) => void>();
  const started: Array<{ id: string; at: number }> = [];
  const ignored: string[] = [];

  const emit = (event: MotionChangeEvent): void => {
    for (const listener of [...listeners]) listener(event);
  };
  const clearEnd = (): void => {
    if (endTimer !== undefined) clearTimeout(endTimer);
    endTimer = undefined;
  };
  const startClip = (id: string, fadeMs: number): MotionClaim | null => {
    const entry = registry[id];
    if (!entry) throw new Error(`unregistered motion: ${id}`);
    clearEnd();
    current = { id, kind: entry.kind, transient: false };
    startedAt = Date.now();
    started.push({ id, at: startedAt });
    emit({
      type: "started",
      motion: {
        id,
        kind: entry.kind,
        loop: entry.loop === true,
        fade_ms: fadeMs,
      } as unknown as ResolvedMotion,
    });
    const claim: MotionClaim = {
      id,
      isActive: () => current?.id === id,
      release: () => true,
    };
    if (!entry.loop && entry.kind !== "state" && entry.kind !== "reactive") {
      endTimer = setTimeout(
        () => {
          endTimer = undefined;
          if (current?.id !== id) return;
          emit({ type: "ended", id, reason: "finished" });
          if (current?.id === id) startClip("idle", 0);
        },
        (DURATION[id] ?? 1) * SECONDS,
      );
    }
    // A listener that played another clip during the start event leaves this claim inactive.
    return current?.id === id ? claim : null;
  };

  const motion: Pick<
    MotionPlayback,
    | "playMotion"
    | "current"
    | "currentTime"
    | "onMotionChange"
    | "endStateMotion"
    | "groundedWeight"
  > = {
    playMotion(signal) {
      if (signal === null) return null;
      const entry = registry[signal.id];
      if (!entry) throw new Error(`unregistered motion: ${signal.id}`);
      const held = heldPosture();
      if (held && !held.admitted.has(signal.id) && entry.kind !== "state") {
        ignored.push(signal.id);
        return null;
      }
      const previous = current?.id;
      if (previous !== undefined && previous !== signal.id) {
        emit({ type: "ended", id: previous, reason: "replaced" });
      }
      if (current?.id === signal.id)
        return { id: signal.id, isActive: () => true, release: () => true };
      return startClip(signal.id, signal.fade_ms ?? 0);
    },
    current: () => current as unknown as ResolvedMotion | null,
    currentTime: () => (current ? (Date.now() - startedAt) / 1000 : null),
    onMotionChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    endStateMotion(id) {
      if (current?.id === id) startClip("idle", 0);
    },
    groundedWeight: () => 1,
  };

  return { motion, started, ignored };
}

async function createHarness() {
  vi.useFakeTimers();
  vi.setSystemTime(0);

  const scene = new THREE.Scene();
  const material = new THREE.MeshBasicMaterial();
  const chair = new THREE.Group();
  chair.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  const loaded = new Set<string>();
  const clips = {
    preload: async (id: string) => {
      loaded.add(id);
    },
    duration: (id: string) => (loaded.has(id) ? (DURATION[id] ?? 1) : null),
  };
  const marks: ReactionMarkId[] = [];
  const warnings: string[] = [];
  const vrm = makeVrm();

  let armchair: ReturnType<typeof createArmchair>;
  const fakeMotion = createFakeMotion(() => armchair?.heldPosture() ?? null);
  armchair = createArmchair({
    scene,
    loader: { loadAsync: async () => ({ scene: chair }) as never },
    motion: fakeMotion.motion,
    clips,
    marks: { showCue: (kind) => marks.push(kind) },
    addRotation: () => {},
    expression: { showIfResting: () => null },
    log: { warn: (msg) => warnings.push(msg) },
  });
  armchair.onVrmLoaded?.(vrm);

  const pools = {
    ...emptyFillerPool(),
    sleep_talk: ["sleep line"],
    wake_light: ["wake light line"],
    wake_deep: ["wake deep line"],
  };
  const fillerLines: Array<{ text: string; tier: FillerTier }> = [];
  const fillerLoop = createFillerLoop({
    speak: (text, tier) => {
      fillerLines.push({ text, tier });
    },
    getPools: () => pools,
    getTiming: () => ({ gapMs: 100, jitterMs: 0, maxRepeats: 2, gapGrowth: 2, longWaitMs: 1000 }),
    isCached: () => true,
    random: () => 0,
  });
  const sleepLines: string[] = [];

  const sequence = createToolPanelSequence();
  const playCommands = (commands: SequenceCommand[]): void => {
    for (const command of commands) {
      if (command.type !== "play") continue;
      const claim = fakeMotion.motion.playMotion({
        id: playedClipId(command.id, true),
        fade_ms: command.fadeMs,
      });
      if (claim === null) {
        const followUp = sequence.onClipIgnored();
        if (followUp.length > 0) playCommands(followUp);
        return;
      }
    }
  };
  fakeMotion.motion.onMotionChange((event) => {
    const forSequence = event.type === "ended" ? { ...event, id: standingClipId(event.id) } : event;
    const commands = sequence.onMotionEvent(forSequence);
    if (commands.length > 0) playCommands(commands);
  });

  const panelState = createPanelState({
    present(presentation) {
      playCommands(sequence.setPresentation(presentation));
    },
    inTurnReactionFree: () => true,
    markOutcome: () => {},
  });

  const pushed: string[] = [];
  const awakeDepths: Array<"light" | "deep" | null> = [];
  const chairRule = createFocusChair({
    isFocusOn: () => true,
    canStartMotion: () => true,
    isConversationFree: () => true,
    isEntranceRunning: () => false,
    stage: new EventTarget(),
    onLineStart: () => () => {},
    renderer: {
      setArmchair: (presentation: ArmchairPresentation | null) => armchair.set(presentation),
      onArmchair: (listener) => armchair.on(listener),
    },
    wakeFaces: () => ({ light: null, deep: null }),
    onTurnAdmitted: () => () => {},
    talksInSleep: () => pools.sleep_talk.length > 0,
    sleepTalk: () => {
      const phrase = fillerLoop.drawSleepTalk();
      if (phrase !== undefined) sleepLines.push(phrase);
      return Promise.resolve();
    },
    pushSit: () => pushed.push("sit"),
    pushLeave: () => pushed.push("leave"),
    holdGazeDisabled: () => () => {},
    reducedMotion: () => false,
    isToolsActive: () => panelState.isActive(),
    now: () => Date.now(),
  });
  chairRule.onAwake((depth) => {
    awakeDepths.push(depth);
    fillerLoop.wake(depth === "light" ? "wake_light" : depth === "deep" ? "wake_deep" : null);
  });

  async function step(dt = 0.1): Promise<void> {
    await vi.advanceTimersByTimeAsync(dt * SECONDS);
    armchair.step({ vrm, dt, elapsed: 0 });
  }
  async function drive(seconds: number, dt = 0.1): Promise<void> {
    for (let i = 0; i < Math.round(seconds / dt); i++) await step(dt);
  }
  async function until(condition: () => boolean, maxSeconds = 8, dt = 0.1): Promise<void> {
    const limit = Date.now() + maxSeconds * SECONDS;
    while (!condition()) {
      if (Date.now() > limit) throw new Error("timed out waiting for the motion join");
      await step(dt);
    }
  }
  const startedIds = (): string[] => fakeMotion.started.map((entry) => entry.id);
  const lastStartedAt = (id: string): number =>
    fakeMotion.started.filter((entry) => entry.id === id).at(-1)!.at;
  const now = (): string | undefined => fakeMotion.motion.current()?.id;

  cleanups.push(() => {
    chairRule.dispose();
    panelState.dispose();
    armchair.dispose();
    fillerLoop.stop();
  });

  await until(() => startedIds().includes(CHAIR_CLIP.watch));
  return {
    panelState,
    chairRule,
    marks,
    warnings,
    startedIds,
    lastStartedAt,
    now,
    drive,
    until,
    fillerLines,
    sleepLines,
    awakeDepths,
    pushed,
  };
}

const openPanel = (
  panelState: ReturnType<typeof createPanelState>,
  turn = "stream:1",
  key = "tool:web_search",
) => panelState.activity({ turn, key, state: "running", panel: "web" });

const closePanel = (panelState: ReturnType<typeof createPanelState>, turn = "stream:1") =>
  panelState.turnOver(turn);

describe("focus chair with tool panels", () => {
  it("stays watching with active panels past the light doze deadline", async () => {
    const h = await createHarness();
    openPanel(h.panelState);
    await h.drive(150, 0.5);

    expect(h.startedIds().filter((id) => id.includes("doze"))).toEqual([]);
    expect(h.marks).not.toContain("zzz");
    expect(h.chairRule.isDozing()).toBe(false);
  });

  it("wakes from the light doze on a 500 ms beat, cuts the wake at 2 s into watching, then pulls the tool panel", async () => {
    const h = await createHarness();
    await h.until(() => h.now() === CHAIR_CLIP.dozeInLight, 3 * MINUTE, 0.5);
    openPanel(h.panelState);
    await h.until(() => h.now() === CHAIR_CLIP.wakeLight);
    const wakeAt = h.lastStartedAt(CHAIR_CLIP.wakeLight);
    await h.until(() => h.now() === "tool_sit_pull");

    expect(h.startedIds()).toEqual([
      CHAIR_CLIP.sitDown,
      CHAIR_CLIP.watchIn,
      CHAIR_CLIP.watch,
      CHAIR_CLIP.dozeInLight,
      CHAIR_CLIP.wakeLight,
      CHAIR_CLIP.watch,
      "tool_sit_pull",
    ]);
    expect(h.lastStartedAt(CHAIR_CLIP.watch) - wakeAt).toBeGreaterThanOrEqual(2 * SECONDS);
    expect(h.lastStartedAt(CHAIR_CLIP.watch) - wakeAt).toBeLessThanOrEqual(2 * SECONDS + 100);
    expect(h.marks).toEqual(["exclamation"]);
    expect(h.fillerLines).toEqual([]);
    expect(h.sleepLines).toEqual([]);
  });

  it("wakes from the deep doze on a 500 ms beat with no sleep talk, then pulls the tool panel", async () => {
    const h = await createHarness();
    await h.until(() => h.now() === CHAIR_CLIP.dozeInDeep, 6 * MINUTE, 0.5);
    const sleepBefore = h.sleepLines.length;
    openPanel(h.panelState);
    await h.until(() => h.now() === "tool_sit_pull");

    expect(h.startedIds()).toEqual([
      CHAIR_CLIP.sitDown,
      CHAIR_CLIP.watchIn,
      CHAIR_CLIP.watch,
      CHAIR_CLIP.dozeInLight,
      CHAIR_CLIP.dozeLight,
      CHAIR_CLIP.dozeInDeep,
      CHAIR_CLIP.wakeDeep,
      CHAIR_CLIP.watch,
      "tool_sit_pull",
    ]);
    expect(h.sleepLines.length).toBe(sleepBefore);
    expect(h.fillerLines).toEqual([]);
    expect(h.awakeDepths).toEqual(["deep"]);
  });

  it("keeps dozing through a tool blip shorter than the notice beat", async () => {
    const h = await createHarness();
    await h.until(() => h.now() === CHAIR_CLIP.dozeLight, 3 * MINUTE, 0.5);
    openPanel(h.panelState);
    await h.drive(0.3);
    closePanel(h.panelState);
    await h.drive(2);

    expect(h.now()).toBe(CHAIR_CLIP.dozeLight);
    expect(h.startedIds().filter((id) => id.includes("wake"))).toEqual([]);
    expect(h.chairRule.isDozing()).toBe(true);
  });

  it("finishes the wake into watching with no tool pull when the panel closes mid-wake", async () => {
    const h = await createHarness();
    await h.until(() => h.now() === CHAIR_CLIP.dozeLight, 3 * MINUTE, 0.5);
    openPanel(h.panelState);
    await h.until(() => h.now() === CHAIR_CLIP.wakeLight);
    await h.drive(0.3);
    closePanel(h.panelState);
    await h.until(() => h.now() === CHAIR_CLIP.watch);
    await h.drive(2);

    expect(h.startedIds().at(-1)).toBe(CHAIR_CLIP.watch);
    expect(h.startedIds()).not.toContain("tool_sit_pull");
    expect(h.fillerLines).toEqual([]);
  });

  it("keeps dozing while the Show tool panels switch is off", async () => {
    const h = await createHarness();
    await h.until(() => h.now() === CHAIR_CLIP.dozeLight, 3 * MINUTE, 0.5);
    openPanel(h.panelState);
    await h.drive(0.3);
    h.panelState.setEnabled(false);
    await h.drive(2);

    expect(h.now()).toBe(CHAIR_CLIP.dozeLight);
    expect(h.startedIds().filter((id) => id.includes("wake"))).toEqual([]);
    expect(h.chairRule.isDozing()).toBe(true);
  });
});
