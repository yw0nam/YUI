import { type VRM, VRMExpression, VRMExpressionManager } from "@pixiv/three-vrm";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { MotionRegistry } from "../../../contract";
import type { ClipLibrary } from "../clip/clip-library";
import { createMotionPlayback, type MotionChangeEvent, type MotionClaim } from "./motion-playback";
import type { HeldPosture } from "./perch-hold";

const IDLE_PATH = "/motions/idle.vrma";
const WAVE_PATH = "/motions/wave.vrma";
const BOW_PATH = "/motions/bow.vrma";
const NOD_PATH = "/motions/nod.vrma";
const SIT_PATH = "/motions/sit.vrma";
const SITTING: HeldPosture = { posture: "sitting", admitted: new Set() };
const PEEKING: HeldPosture = { posture: "peeking", admitted: new Set() };

const registry: MotionRegistry = {
  idle: {
    vrma_path: IDLE_PATH,
    kind: "ambient",
    loop: true,
    priority: 0,
    interrupt_policy: "replace",
    fade_ms: 0,
    grounded: true,
  },
  wave: {
    vrma_path: WAVE_PATH,
    kind: "oneshot",
    loop: false,
    priority: 70,
    interrupt_policy: "replace",
    fade_ms: 0,
  },
  sit: {
    vrma_path: SIT_PATH,
    kind: "oneshot",
    loop: false,
    priority: 70,
    interrupt_policy: "replace",
    fade_ms: 200,
  },
  nod: {
    vrma_path: NOD_PATH,
    kind: "oneshot",
    loop: false,
    priority: 80,
    interrupt_policy: "replace",
    fade_ms: 200,
    grounded: true,
    fallback: "sit",
  },
  bow: {
    vrma_path: BOW_PATH,
    kind: "oneshot",
    loop: false,
    priority: 70,
    interrupt_policy: "replace",
    fade_ms: 0,
    fallback: "nod",
  },
};

/** Lets startMotion's async clip loads settle before asserting. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function makePlayback(
  loadImpl?: (path: string) => Promise<THREE.AnimationClip | null>,
  motions: MotionRegistry = registry,
  heldPosture: () => HeldPosture | null = () => null,
) {
  /** Paths whose load failed; the real library never refetches one. */
  const dead = new Set<string>();
  const clips = {
    load: vi.fn(
      async (
        path: string,
        _rootLockY?: boolean,
        _rootKeepXz?: boolean,
        _mirror?: boolean,
      ): Promise<THREE.AnimationClip | null> => {
        const clip = loadImpl ? await loadImpl(path) : new THREE.AnimationClip(path, 1, []);
        if (!clip) dead.add(path);
        return clip;
      },
    ),
    isDead: (path: string) => dead.has(path),
  };
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const vrm = { scene: new THREE.Object3D() } as unknown as VRM;
  const motion = createMotionPlayback({
    clips: clips as Pick<ClipLibrary, "load" | "isDead">,
    registry: motions,
    heldPosture,
    log,
  });
  return { motion, clips, log, vrm };
}

describe("createMotionPlayback", () => {
  it("a oneshot's finish drives the next motion", async () => {
    const { motion, clips, vrm } = makePlayback();
    motion.onVrmLoaded(vrm);
    await flush();
    expect(motion.current()?.id).toBe("idle");
    expect(motion.isConverging()).toBe(false);

    motion.playMotion({ id: "wave" });
    // Committed but not yet started: the running action is still idle's, so no playhead.
    expect(motion.currentTime()).toBeNull();
    await flush();
    expect(motion.current()?.id).toBe("wave");
    expect(motion.currentTime()).toBe(0);
    expect(motion.isConverging()).toBe(true);

    // Past the 1s clip end — the mixer dispatches "finished" for the oneshot.
    motion.step({ dt: 1.5 });
    await flush();

    expect(motion.current()?.id).toBe("idle");
    const idleLoads = clips.load.mock.calls.filter(([path]) => path === IDLE_PATH);
    expect(idleLoads.length).toBeGreaterThanOrEqual(2);
  });

  it("a failed clip falls back to the idle baseline", async () => {
    const { motion, log, vrm } = makePlayback(async (path) =>
      path === WAVE_PATH ? null : new THREE.AnimationClip(path, 1, []),
    );
    motion.onVrmLoaded(vrm);
    await flush();

    motion.playMotion({ id: "wave" });
    await flush();

    expect(motion.current()?.id).toBe("idle");
    expect(log.warn).toHaveBeenCalledWith(
      "motion_fallback",
      expect.objectContaining({ failed_id: "wave" }),
    );
  });

  it("a failed clip plays its motion's fallback", async () => {
    const { motion, vrm } = makePlayback(async (path) =>
      path === BOW_PATH ? null : new THREE.AnimationClip(path, 1, []),
    );
    motion.onVrmLoaded(vrm);
    await flush();

    motion.playMotion({ id: "bow" });
    await flush();

    expect(motion.current()?.id).toBe("nod");
  });

  it("a failed fallback plays the baseline, never the fallback's own fallback", async () => {
    const { motion, clips, vrm } = makePlayback(async (path) =>
      path === BOW_PATH || path === NOD_PATH ? null : new THREE.AnimationClip(path, 1, []),
    );
    motion.onVrmLoaded(vrm);
    await flush();

    motion.playMotion({ id: "bow" });
    await flush();

    const loaded = clips.load.mock.calls.map(([path]) => path);
    expect(loaded).toContain(NOD_PATH);
    expect(loaded).not.toContain(SIT_PATH);
    expect(motion.current()?.id).toBe("idle");
  });
});

describe("createMotionPlayback — cut to baseline", () => {
  it("hard-cuts a return to the baseline already fading", async () => {
    const { motion, vrm } = makePlayback(undefined, {
      ...registry,
      idle: { ...registry.idle, fade_ms: 500 },
    });
    const started: Array<[string, number]> = [];
    motion.onMotionChange((event) => {
      if (event.type === "started") started.push([event.motion.id, event.motion.fade_ms]);
    });
    motion.onVrmLoaded(vrm);
    await flush();
    started.length = 0;

    motion.playMotion({ id: "wave", fade_ms: 500 });
    await flush();
    motion.playMotion(null);
    await flush();
    expect(motion.current()?.id).toBe("idle");
    expect(started.at(-1)).toEqual(["idle", 500]);

    motion.cutToBaseline();
    expect(started.at(-1)).toEqual(["idle", 0]);
    expect(motion.current()?.id).toBe("idle");
  });

  it("leaves a motion that took her body playing when cut to the baseline", async () => {
    const { motion, vrm } = makePlayback();
    motion.onVrmLoaded(vrm);
    await flush();
    motion.playMotion({ id: "nod" });
    await flush();
    expect(motion.current()?.id).toBe("nod");

    await motion.cutToBaseline();

    expect(motion.current()?.id).toBe("nod");
  });

  it("resolves only once the baseline clip is loaded and poses the bones at a zero step", async () => {
    const IDLE_DEG = 10;
    const WAVE_DEG = -20;
    const rotationOf = (deg: number): THREE.Quaternion =>
      new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        THREE.MathUtils.degToRad(deg),
      );
    const clipOf = (path: string, deg: number): THREE.AnimationClip => {
      const q = rotationOf(deg).toArray();
      return new THREE.AnimationClip(path, 1, [
        new THREE.QuaternionKeyframeTrack("head.quaternion", [0, 1], [...q, ...q]),
      ]);
    };
    let idleGate: Promise<void> = Promise.resolve();
    let releaseIdle: () => void = () => {};
    const { motion, vrm } = makePlayback(async (path) => {
      if (path === IDLE_PATH) await idleGate;
      return path === IDLE_PATH ? clipOf(IDLE_PATH, IDLE_DEG) : clipOf(path, WAVE_DEG);
    });
    const head = new THREE.Object3D();
    head.name = "head";
    vrm.scene.add(head);
    motion.onVrmLoaded(vrm);
    await flush();
    motion.playMotion({ id: "wave" });
    await flush();
    motion.step({ dt: 0 });
    expect(THREE.MathUtils.radToDeg(head.quaternion.angleTo(rotationOf(WAVE_DEG)))).toBeLessThan(
      0.5,
    );

    idleGate = new Promise<void>((resolve) => {
      releaseIdle = resolve;
    });
    motion.playMotion(null);
    await flush();
    expect(motion.current()?.id).toBe("idle");

    const cut = motion.cutToBaseline() as unknown as Promise<void>;
    let settled = false;
    void Promise.resolve(cut).then(() => {
      settled = true;
    });
    await flush();
    expect(settled).toBe(false);

    releaseIdle();
    await cut;
    motion.step({ dt: 0 });
    expect(motion.current()?.id).toBe("idle");
    expect(THREE.MathUtils.radToDeg(head.quaternion.angleTo(rotationOf(IDLE_DEG)))).toBeLessThan(
      0.5,
    );
  });
});

describe("createMotionPlayback — per-play mirror", () => {
  it("loads and plays the mirrored clip when the play signal asks for it", async () => {
    const { motion, clips, vrm } = makePlayback();
    motion.onVrmLoaded(vrm);
    await flush();

    motion.playMotion({ id: "wave", mirror: true });
    await flush();

    expect(clips.load).toHaveBeenLastCalledWith(WAVE_PATH, false, false, true, undefined);
  });
});

describe("createMotionPlayback — a hold's root point", () => {
  const TAP_PATH = "/motions/tool_tap.vrma";
  const heldRegistry: MotionRegistry = {
    ...registry,
    tool_tap: {
      vrma_path: TAP_PATH,
      kind: "reactive",
      loop: true,
      priority: 60,
      interrupt_policy: "ignore",
      fade_ms: 80,
    },
  };
  const held: HeldPosture = {
    posture: "sitting",
    admitted: new Set(["tool_tap"]),
    rootAt: { y: 0.6, z: -0.4 },
  };

  it("loads a clip under a hold with a point at that point, and at none without the hold", async () => {
    const seated = makePlayback(undefined, heldRegistry, () => held);
    seated.motion.onVrmLoaded(seated.vrm);
    await flush();
    seated.motion.playMotion({ id: "tool_tap" });
    await flush();
    const withHold = seated.clips.load.mock.calls.at(-1);

    const free = makePlayback(undefined, heldRegistry);
    free.motion.onVrmLoaded(free.vrm);
    await flush();
    free.motion.playMotion({ id: "tool_tap" });
    await flush();
    const withoutHold = free.clips.load.mock.calls.at(-1);

    expect([withHold, withoutHold]).toEqual([
      [TAP_PATH, false, false, false, { y: 0.6, z: -0.4 }],
      [TAP_PATH, false, false, false, undefined],
    ]);
  });
});

describe("createMotionPlayback — idle pool", () => {
  it("plays a clip of a supplied idle list that the registry variants do not hold", async () => {
    const staged = ["/motions/closer_a.vrma", "/motions/closer_b.vrma"];
    const { motion, clips, vrm } = makePlayback(undefined, {
      ...registry,
      idle: { ...registry.idle!, variants: [IDLE_PATH, "/motions/idle_b.vrma"] },
    });
    motion.setIdleVariants(staged);
    motion.onVrmLoaded(vrm);
    await flush();

    expect(staged).toContain(motion.current()?.vrma_path);
    expect(clips.load.mock.calls.map(([path]) => path)).toEqual([motion.current()?.vrma_path]);
  });
});

describe("createMotionPlayback — a motion started mid-crossfade", () => {
  const IDLE_XFADE_PATH = "/motions/xfade-idle.vrma";
  const POINT_XFADE_PATH = "/motions/xfade-point.vrma";
  const THINK_XFADE_PATH = "/motions/xfade-think.vrma";
  const IDLE_DEG = 10;
  const POINT_DEG = 20;
  const THINK_DEG = -5;

  const rotationOf = (deg: number): THREE.Quaternion =>
    new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      THREE.MathUtils.degToRad(deg),
    );

  /** A 2 s clip holding one constant head rotation of `deg` about Y. */
  function headClip(path: string, deg: number): THREE.AnimationClip {
    const q = rotationOf(deg).toArray();
    return new THREE.AnimationClip(path, 2, [
      new THREE.QuaternionKeyframeTrack("head.quaternion", [0, 2], [...q, ...q]),
    ]);
  }

  const xfadeRegistry: MotionRegistry = {
    idle: {
      vrma_path: IDLE_XFADE_PATH,
      kind: "ambient",
      loop: true,
      priority: 0,
      interrupt_policy: "replace",
      fade_ms: 200,
    },
    point: {
      vrma_path: POINT_XFADE_PATH,
      kind: "state",
      loop: true,
      priority: 50,
      interrupt_policy: "replace",
      fade_ms: 200,
    },
    think: {
      vrma_path: THINK_XFADE_PATH,
      kind: "state",
      loop: true,
      priority: 60,
      interrupt_policy: "replace",
      fade_ms: 200,
    },
  };

  /** Starts playback on a VRM whose scene holds the "head" node, and records each 60 fps step. */
  async function start() {
    // The real ClipLibrary returns one cached clip per path; a fresh clip per load hides a reused action.
    const byPath = new Map([
      [IDLE_XFADE_PATH, headClip(IDLE_XFADE_PATH, IDLE_DEG)],
      [POINT_XFADE_PATH, headClip(POINT_XFADE_PATH, POINT_DEG)],
      [THINK_XFADE_PATH, headClip(THINK_XFADE_PATH, THINK_DEG)],
    ]);
    const { motion, vrm } = makePlayback(async (path) => byPath.get(path) ?? null, xfadeRegistry);
    const head = new THREE.Object3D();
    head.name = "head";
    vrm.scene.add(head);
    motion.onVrmLoaded(vrm);
    await flush();

    const steps: number[] = [];
    let recording = false;
    const previous = head.quaternion.clone();
    return {
      motion,
      head,
      steps,
      record: () => {
        recording = true;
      },
      step(frames: number) {
        for (let i = 0; i < frames; i++) {
          motion.step({ dt: 1 / 60 });
          if (recording) steps.push(THREE.MathUtils.radToDeg(previous.angleTo(head.quaternion)));
          previous.copy(head.quaternion);
        }
      },
    };
  }

  it.each([
    ["point → think → idle 67 ms later", true],
    ["idle → think → idle 67 ms later", false],
  ] as const)("keeps every one-frame head turn under 3° and settles on idle: %s", async (_name, startsFromPoint) => {
    const { motion, head, steps, record, step } = await start();
    expect(motion.current()?.id).toBe("idle");
    step(30); // the baseline's own fade-in, before the first request
    record();
    if (startsFromPoint) {
      motion.playMotion({ id: "point" });
      await flush();
      expect(motion.current()?.id).toBe("point");
      step(30);
    }
    motion.playMotion({ id: "think" });
    await flush();
    expect(motion.current()?.id).toBe("think");
    step(4); // 67 ms at 60 fps
    motion.playMotion({ id: "idle" });
    await flush();
    expect(motion.current()?.id).toBe("idle");
    step(60);

    expect(steps.length).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThan(3);
    expect(THREE.MathUtils.radToDeg(head.quaternion.angleTo(rotationOf(IDLE_DEG)))).toBeLessThan(
      0.5,
    );
  });

  it("an idle clip whose fade was overtaken plays at full weight when it returns", async () => {
    const { motion, head, step } = await start();
    expect(motion.current()?.id).toBe("idle");
    step(30);
    motion.playMotion({ id: "think" });
    await flush();
    expect(motion.current()?.id).toBe("think");
    step(4);
    motion.playMotion({ id: "idle" });
    await flush();
    expect(motion.current()?.id).toBe("idle");
    step(60);
    motion.playMotion({ id: "think" });
    await flush();
    expect(motion.current()?.id).toBe("think");
    step(30);
    motion.playMotion({ id: "idle" });
    await flush();
    expect(motion.current()?.id).toBe("idle");
    step(30);

    expect(THREE.MathUtils.radToDeg(head.quaternion.angleTo(rotationOf(IDLE_DEG)))).toBeLessThan(
      0.5,
    );
  });

  it("a motion that has not drawn a frame yet still fades out when the next one starts", async () => {
    const { motion, head, step } = await start();
    expect(motion.current()?.id).toBe("idle");
    step(30);
    motion.playMotion({ id: "think" });
    await flush();
    expect(motion.current()?.id).toBe("think");
    motion.step({ dt: 0 });
    motion.playMotion({ id: "idle" });
    await flush();
    expect(motion.current()?.id).toBe("idle");
    step(60);

    expect(THREE.MathUtils.radToDeg(head.quaternion.angleTo(rotationOf(IDLE_DEG)))).toBeLessThan(
      0.5,
    );
  });
});

describe("createMotionPlayback — a hard-cut clip's expression track", () => {
  const HAPPY_PATH = "/motions/happy.vrma";

  const hardCutRegistry: MotionRegistry = {
    idle: {
      vrma_path: IDLE_PATH,
      kind: "ambient",
      loop: true,
      priority: 0,
      interrupt_policy: "replace",
      fade_ms: 0,
      grounded: true,
    },
    happy: {
      vrma_path: HAPPY_PATH,
      kind: "state",
      loop: true,
      priority: 50,
      interrupt_policy: "replace",
      fade_ms: 0,
    },
  };

  /** A VRM whose scene holds the node the mixer binds `VRMExpression_happy.weight` to. */
  async function loaded() {
    const expression = new VRMExpression("happy");
    const expressionManager = new VRMExpressionManager();
    expressionManager.registerExpression(expression);
    const clip = new THREE.AnimationClip(HAPPY_PATH, 1, [
      new THREE.NumberKeyframeTrack("VRMExpression_happy.weight", [0, 1], [0.8, 0.8]),
    ]);
    const made = makePlayback(
      async (path) => (path === HAPPY_PATH ? clip : new THREE.AnimationClip(path, 1, [])),
      hardCutRegistry,
    );
    made.vrm.scene.add(expression);
    (made.vrm as { expressionManager?: VRMExpressionManager }).expressionManager =
      expressionManager;
    made.motion.onVrmLoaded(made.vrm);
    await flush();
    return { ...made, expression, expressionManager };
  }

  it("restores a hard-cut expression to zero, not the weight it held before the clip", async () => {
    const { motion, expression, expressionManager } = await loaded();
    expressionManager.setValue("happy", 0.35); // a face the mixer did not author

    motion.playMotion({ id: "happy" });
    await flush();
    motion.step({ dt: 1 / 60 });
    expect(expression.weight).toBeCloseTo(0.8, 5);

    motion.playMotion(null); // hard cut back to the idle baseline
    await flush();
    expect(expression.weight).toBe(0);
  });
});

describe("groundedWeight", () => {
  // idle is grounded (no fade), sit is not (200 ms fade), nod is grounded (200 ms fade), wave is not (no fade).
  it.each([
    ["a grounded motion at rest", [0.1], [1]],
    [
      "a 200 ms fade to an ungrounded motion, mid-fade and past its end",
      ["sit", 0.1, 0.15],
      [0.5, 0],
    ],
    // 50 ms into nod: idle 0.5625 + nod 0.25, over a total weight of 1.0.
    [
      "a grounded motion interrupting that fade 50 ms in",
      ["sit", 0.05, "nod", 0.05],
      [0.75, 0.8125],
    ],
    ["a zero-fade switch to an ungrounded motion", [0.1, "wave", 0.1], [1, 0]],
    // sit never drew a frame: only idle and nod, both grounded, make the pose.
    ["a motion replaced before its first frame", [0.1, "sit", "nod", 0.01], [1, 1]],
  ] as const)("follows the crossfade: %s", async (_title, steps, expected) => {
    const { motion, vrm } = makePlayback();
    motion.onVrmLoaded(vrm);
    await flush();
    const weights: number[] = [];
    for (const s of steps) {
      if (typeof s === "string") {
        motion.playMotion({ id: s });
        await flush();
      } else {
        motion.step({ dt: s });
        weights.push(Math.round(motion.groundedWeight() * 1e6) / 1e6);
      }
    }
    expect(weights).toEqual(expected);
  });
});

describe("createMotionPlayback — motion changes and finishMotion", () => {
  const toolRegistry: MotionRegistry = {
    ...registry,
    thinking: {
      vrma_path: "/motions/thinking.vrma",
      kind: "state",
      loop: true,
      priority: 50,
      interrupt_policy: "ignore",
      fade_ms: 0,
      grounded: true,
    },
    tool_pull: {
      vrma_path: "/motions/tool_pull.vrma",
      kind: "oneshot",
      loop: false,
      priority: 60,
      interrupt_policy: "ignore",
      fade_ms: 0,
      grounded: true,
    },
    tool_tap: {
      vrma_path: "/motions/tool_tap.vrma",
      kind: "reactive",
      loop: true,
      priority: 60,
      interrupt_policy: "ignore",
      fade_ms: 80,
      grounded: true,
    },
  };

  it("the listener hears a oneshot start and its finished end", async () => {
    const { motion, vrm } = makePlayback(undefined, toolRegistry);
    motion.onVrmLoaded(vrm);
    await flush();

    const events: Array<{ type: string; id: string; reason?: string }> = [];
    const off = motion.onMotionChange((ev: MotionChangeEvent) => {
      if (ev.type === "started") events.push({ type: "started", id: ev.motion.id });
      else events.push({ type: "ended", id: ev.id, reason: ev.reason });
    });

    motion.playMotion({ id: "wave" });
    await flush();
    motion.step({ dt: 1.5 });
    await flush();
    off();

    expect(events).toEqual([
      { type: "ended", id: "idle", reason: "replaced" },
      { type: "started", id: "wave" },
      { type: "ended", id: "wave", reason: "finished" },
      { type: "started", id: "idle" },
    ]);
  });

  it("the listener hears the clip a replaced registry cuts end, then the baseline start", async () => {
    const { motion, vrm } = makePlayback(undefined, toolRegistry);
    motion.onVrmLoaded(vrm);
    motion.playMotion({ id: "tool_tap" });
    await flush();
    const events: string[] = [];
    motion.onMotionChange((ev) => {
      if (ev.type === "started") events.push(`started:${ev.motion.id}`);
      else events.push(`ended:${ev.id}:${ev.reason}`);
    });

    motion.setRegistry({ ...toolRegistry });

    expect(events).toEqual(["ended:tool_tap:replaced", "started:idle"]);
  });

  it("ending tool_tap by id returns to thinking rather than baseline, while ending a non-current motion changes nothing", async () => {
    const { motion, vrm } = makePlayback(undefined, toolRegistry);
    motion.onVrmLoaded(vrm);
    await flush();

    motion.playMotion({ id: "thinking" });
    await flush();
    motion.playMotion({ id: "tool_tap" });
    await flush();

    motion.finishMotion("wave");
    const afterNonCurrent = motion.current()?.id ?? null;

    motion.finishMotion("tool_tap", 300);
    await flush();
    const afterTapFinished = motion.current()?.id ?? null;

    expect([afterNonCurrent, afterTapFinished]).toEqual(["tool_tap", "thinking"]);
  });

  it("a failed clip fallback emits ended and started for the fallback motion", async () => {
    const { motion, vrm } = makePlayback(
      async (path) => (path === WAVE_PATH ? null : new THREE.AnimationClip(path, 1, [])),
      toolRegistry,
    );
    motion.onVrmLoaded(vrm);
    await flush();

    const events: Array<{ type: string; id: string; reason?: string }> = [];
    motion.onMotionChange((ev: MotionChangeEvent) => {
      if (ev.type === "started") events.push({ type: "started", id: ev.motion.id });
      else events.push({ type: "ended", id: ev.id, reason: ev.reason });
    });

    motion.playMotion({ id: "wave" });
    await flush();

    expect(events).toEqual([
      { type: "ended", id: "idle", reason: "replaced" },
      { type: "started", id: "wave" },
      { type: "ended", id: "wave", reason: "replaced" },
      { type: "started", id: "idle" },
    ]);
  });

  it("chaining tool_tap inside tool_pull's finished listener leaves tool_tap current without starting thinking in between", async () => {
    const { motion, clips, vrm } = makePlayback(undefined, toolRegistry);
    motion.onVrmLoaded(vrm);
    await flush();

    motion.playMotion({ id: "thinking" });
    await flush();
    const thinkingLoadsBefore = clips.load.mock.calls.filter(
      ([path]) => path === "/motions/thinking.vrma",
    ).length;

    const events: Array<{ type: string; id: string; reason?: string }> = [];
    motion.onMotionChange((ev: MotionChangeEvent) => {
      if (ev.type === "started") {
        events.push({ type: "started", id: ev.motion.id });
      } else {
        events.push({ type: "ended", id: ev.id, reason: ev.reason });
        if (ev.id === "tool_pull" && ev.reason === "finished") {
          motion.playMotion({ id: "tool_tap", fade_ms: 80 });
        }
      }
    });

    motion.playMotion({ id: "tool_pull" });
    await flush();
    motion.step({ dt: 1.5 });
    await flush();

    const thinkingLoadsAfter = clips.load.mock.calls.filter(
      ([path]) => path === "/motions/thinking.vrma",
    ).length;

    expect(motion.current()?.id).toBe("tool_tap");
    expect(thinkingLoadsAfter).toBe(thinkingLoadsBefore);
    expect(events).toEqual([
      { type: "ended", id: "thinking", reason: "replaced" },
      { type: "started", id: "tool_pull" },
      { type: "ended", id: "tool_pull", reason: "finished" },
      { type: "ended", id: "thinking", reason: "replaced" },
      { type: "started", id: "tool_tap" },
    ]);
  });
});

describe("createMotionPlayback — endStateMotion", () => {
  const THINKING_PATH = "/motions/thinking.vrma";
  const THINKING_FREE_PATH = "/motions/thinking_free.vrma";
  const TAP_PATH = "/motions/tool_tap.vrma";

  const stateRegistry: MotionRegistry = {
    ...registry,
    thinking: {
      vrma_path: THINKING_PATH,
      kind: "state",
      loop: true,
      priority: 50,
      interrupt_policy: "ignore",
      fade_ms: 0,
      fallback: "thinking_free",
    },
    thinking_free: {
      vrma_path: THINKING_FREE_PATH,
      kind: "state",
      loop: true,
      priority: 50,
      interrupt_policy: "ignore",
      fade_ms: 0,
    },
    tool_tap: {
      vrma_path: TAP_PATH,
      kind: "reactive",
      loop: true,
      priority: 60,
      interrupt_policy: "ignore",
      fade_ms: 0,
    },
  };

  async function loaded(
    loadImpl?: (path: string) => Promise<THREE.AnimationClip | null>,
    heldPosture?: () => HeldPosture | null,
  ) {
    const made = makePlayback(loadImpl, stateRegistry, heldPosture);
    made.motion.onVrmLoaded(made.vrm);
    await flush();
    return made;
  }

  /** What she does where `thinking`'s own clip cannot load: its fallback plays. */
  const failingThinking = async (path: string): Promise<THREE.AnimationClip | null> =>
    path === THINKING_PATH ? null : new THREE.AnimationClip(path, 1, []);

  it.each([
    {
      label: "while it plays",
      cover: "none" as const,
      playing: "idle",
      before: ["ended:thinking:replaced", "started:idle"],
      after: ["ended:thinking:replaced", "started:idle"],
    },
    {
      label: "under a covering clip",
      cover: "tool_tap" as const,
      playing: "tool_tap",
      before: [],
      after: ["ended:tool_tap:finished", "started:idle"],
    },
    {
      label: "under a kept clip",
      cover: "kept" as const,
      playing: "wave",
      before: [],
      after: ["ended:wave:finished", "started:idle"],
    },
    {
      label: "when its fallback played instead",
      cover: "fallback" as const,
      playing: "idle",
      before: ["ended:thinking_free:replaced", "started:idle"],
      after: ["ended:thinking_free:replaced", "started:idle"],
    },
  ])("ends thinking and the next motion is the baseline: $label", async (row) => {
    const load = row.cover === "fallback" ? failingThinking : undefined;
    const { motion } = await loaded(load);
    motion.playMotion({ id: "thinking" });
    await flush();
    if (row.cover === "tool_tap") {
      motion.playMotion({ id: "tool_tap" });
      await flush();
    }
    if (row.cover === "kept") {
      motion.playMotion({ id: "wave", keep: true });
      await flush();
    }
    const events: string[] = [];
    motion.onMotionChange((ev) => {
      if (ev.type === "started") events.push(`started:${ev.motion.id}`);
      else events.push(`ended:${ev.id}:${ev.reason}`);
    });

    motion.endStateMotion("thinking");
    await flush();
    expect([motion.current()?.id, events]).toEqual([row.playing, row.before]);

    if (row.cover === "tool_tap") motion.finishMotion("tool_tap");
    if (row.cover === "kept") {
      motion.releaseKept();
      motion.step({ dt: 1.5 });
    }
    await flush();
    expect([motion.current()?.id, events]).toEqual(["idle", row.after]);
  });

  it("leaves the state playing under a held posture, while a free one returns to baseline", async () => {
    const held = await loaded(undefined, () => SITTING);
    held.motion.playMotion({ id: "thinking" });
    await flush();
    held.motion.endStateMotion("thinking");
    await flush();
    expect(held.motion.current()?.id).toBe("thinking");

    const free = await loaded();
    free.motion.playMotion({ id: "thinking" });
    await flush();
    free.motion.endStateMotion("thinking");
    await flush();
    expect(free.motion.current()?.id).toBe("idle");
  });
});

describe("createMotionPlayback — the claim playMotion returns", () => {
  const claimRegistry: MotionRegistry = {
    ...registry,
    low: {
      vrma_path: "/motions/low.vrma",
      kind: "oneshot",
      loop: false,
      priority: 10,
      interrupt_policy: "ignore",
      fade_ms: 0,
    },
    spin: {
      vrma_path: "/motions/spin.vrma",
      kind: "state",
      loop: true,
      crossfade_loop: true,
      priority: 60,
      interrupt_policy: "replace",
      fade_ms: 0,
    },
    thinking: {
      vrma_path: "/motions/thinking.vrma",
      kind: "state",
      loop: true,
      priority: 50,
      interrupt_policy: "replace",
      fade_ms: 0,
      fallback: "thinking_free",
    },
    thinking_free: {
      vrma_path: "/motions/thinking_free.vrma",
      kind: "state",
      loop: true,
      priority: 50,
      interrupt_policy: "replace",
      fade_ms: 0,
    },
  };

  async function loaded(
    loadImpl?: (path: string) => Promise<THREE.AnimationClip | null>,
    heldPosture?: () => HeldPosture | null,
  ) {
    const made = makePlayback(loadImpl, claimRegistry, heldPosture);
    made.motion.onVrmLoaded(made.vrm);
    await flush();
    return made;
  }

  it("is active for the clip it started, and names it", async () => {
    const { motion } = await loaded();

    const claim = motion.playMotion({ id: "wave" });

    expect(claim?.id).toBe("wave");
    expect(claim?.isActive()).toBe(true);
  });

  it.each([
    [
      "a request the playing clip's policy ignores",
      async () => {
        const made = await loaded();
        made.motion.playMotion({ id: "wave" });
        return made.motion.playMotion({ id: "low" });
      },
    ],
    [
      "a request while a held posture suppresses it",
      async () => (await loaded(undefined, () => SITTING)).motion.playMotion({ id: "wave" }),
    ],
    [
      "a return to baseline",
      async () => {
        const { motion } = await loaded();
        motion.playMotion({ id: "wave" });
        return motion.playMotion(null);
      },
    ],
    [
      "a request before any VRM loaded",
      async () => makePlayback(undefined, claimRegistry).motion.playMotion({ id: "wave" }),
    ],
    [
      "a request with no registry",
      async () => {
        const motion = createMotionPlayback({
          clips: { load: vi.fn(), isDead: vi.fn(() => false) },
          registry: undefined,
          heldPosture: () => null,
          log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
        });
        return motion.playMotion({ id: "wave" });
      },
    ],
  ])("is null for %s", async (_label, play) => {
    expect(await play()).toBeNull();
  });

  it("leaves the claim of the clip a refused request left playing", async () => {
    const { motion } = await loaded();
    const claim = motion.playMotion({ id: "wave" });

    motion.playMotion({ id: "low" });

    expect(claim?.isActive()).toBe(true);
  });

  it.each([
    [
      "another clip replaces it",
      (m: ReturnType<typeof makePlayback>) => m.motion.playMotion({ id: "sit" }),
    ],
    [
      "a return to baseline is asked",
      (m: ReturnType<typeof makePlayback>) => m.motion.playMotion(null),
    ],
    ["the VRM is disposed", (m: ReturnType<typeof makePlayback>) => m.motion.onVrmDisposed()],
    [
      "the registry is replaced",
      (m: ReturnType<typeof makePlayback>) => m.motion.setRegistry(claimRegistry),
    ],
    [
      "a non-cycle clip finishes",
      (m: ReturnType<typeof makePlayback>) => {
        m.motion.step({ dt: 1.5 });
      },
    ],
  ])("goes inactive when %s", async (_label, change) => {
    const made = await loaded();
    const claim = made.motion.playMotion({ id: "wave" });
    await flush();

    change(made);
    await flush();

    expect(claim?.isActive()).toBe(false);
  });

  it("stays active when a cycle clip rotates to its next variant", async () => {
    const { motion } = await loaded();
    const claim = motion.playMotion({ id: "spin" });
    await flush();

    motion.step({ dt: 1.5 });
    await flush();

    expect(motion.current()?.id).toBe("spin");
    expect(claim?.isActive()).toBe(true);
  });

  it("stays active when the clip's configured fallback plays in its place", async () => {
    const { motion } = await loaded(async (path) =>
      path === "/motions/thinking.vrma" ? null : new THREE.AnimationClip(path, 1, []),
    );
    const claim = motion.playMotion({ id: "thinking" });
    await flush();

    expect(motion.current()?.id).toBe("thinking_free");
    expect(claim?.isActive()).toBe(true);
  });

  it("goes inactive when a failed clip falls back to the baseline", async () => {
    const { motion } = await loaded(async (path) =>
      path === WAVE_PATH ? null : new THREE.AnimationClip(path, 1, []),
    );
    const claim = motion.playMotion({ id: "wave" });
    await flush();

    expect(motion.current()?.id).toBe("idle");
    expect(claim?.isActive()).toBe(false);
  });

  it("releases to baseline once, and only while active", async () => {
    const { motion } = await loaded();
    const claim = motion.playMotion({ id: "wave" });
    await flush();

    expect(claim?.release()).toBe(true);
    expect(motion.current()?.id).toBe("idle");
    expect(claim?.isActive()).toBe(false);
    expect(claim?.release()).toBe(false);
  });

  it("does not return to baseline when it was replaced before the release", async () => {
    const { motion } = await loaded();
    const claim = motion.playMotion({ id: "wave" });
    motion.playMotion({ id: "sit" });
    await flush();

    expect(claim?.release()).toBe(false);
    expect(motion.current()?.id).toBe("sit");
  });

  it("releases to true even when a kept clip defers the return to baseline", async () => {
    const { motion } = await loaded();
    const claim = motion.playMotion({ id: "wave", keep: true });
    await flush();

    expect(claim?.release()).toBe(true);
    expect(motion.current()?.id).toBe("wave");
    expect(claim?.isActive()).toBe(false);
  });

  it("is re-entrant safe when a listener releases during the release", async () => {
    const { motion } = await loaded();
    const claim = motion.playMotion({ id: "wave" });
    await flush();
    const inner: boolean[] = [];
    motion.onMotionChange((ev) => {
      if (ev.type === "started" && ev.motion.id === "idle") inner.push(claim?.release() ?? true);
    });

    expect(claim?.release()).toBe(true);
    expect(inner).toEqual([false]);
  });

  it("is null when a listener replaces the clip during the same call", async () => {
    const { motion } = await loaded();
    let replacement: MotionClaim | null = null as MotionClaim | null;
    motion.onMotionChange((ev) => {
      if (ev.type === "started" && ev.motion.id === "wave") {
        replacement = motion.playMotion({ id: "sit" });
      }
    });

    const claim = motion.playMotion({ id: "wave" });

    expect(claim).toBeNull();
    expect(replacement).not.toBeNull();
    expect(replacement?.isActive()).toBe(true);
  });

  it("keeps mirroring a cycle clip when its cycle rotates to the next variant", async () => {
    const { motion, clips } = await loaded();
    motion.playMotion({ id: "spin", mirror: true });
    await flush();
    clips.load.mockClear();

    motion.step({ dt: 1.5 });
    await flush();

    const spinLoads = clips.load.mock.calls.filter(([path]) => path === "/motions/spin.vrma");
    expect(spinLoads.length).toBeGreaterThanOrEqual(1);
    expect(spinLoads.at(-1)?.[3]).toBe(true);
  });

  it("keeps mirroring a held-posture state clip when setRegistry restores baseline", async () => {
    const { motion, clips } = await loaded(undefined, () => PEEKING);
    motion.playMotion({ id: "thinking", mirror: true });
    await flush();
    clips.load.mockClear();

    motion.setRegistry(claimRegistry);
    await flush();

    const loads = clips.load.mock.calls.filter(([path]) => path === "/motions/thinking.vrma");
    expect(loads.length).toBeGreaterThanOrEqual(1);
    expect(loads.at(-1)?.[3]).toBe(true);
  });

  it("forwards mirror to a configured fallback clip, never to the idle baseline", async () => {
    const thinking = await loaded(async (path) =>
      path === "/motions/thinking.vrma" ? null : new THREE.AnimationClip(path, 1, []),
    );
    thinking.motion.playMotion({ id: "thinking", mirror: true });
    await flush();
    const freeLoads = thinking.clips.load.mock.calls.filter(
      ([path]) => path === "/motions/thinking_free.vrma",
    );
    expect(freeLoads.at(-1)?.[3]).toBe(true);

    const wave = await loaded(async (path) =>
      path === WAVE_PATH ? null : new THREE.AnimationClip(path, 1, []),
    );
    wave.clips.load.mockClear();
    wave.motion.playMotion({ id: "wave", mirror: true });
    await flush();
    const idleLoads = wave.clips.load.mock.calls.filter(([path]) => path === IDLE_PATH);
    expect(idleLoads.length).toBeGreaterThanOrEqual(1);
    expect(idleLoads.at(-1)?.[3] ?? false).toBe(false);
  });

  it("returns to an upright idle baseline when exiting a mirrored state clip", async () => {
    const { motion, clips } = await loaded();
    motion.playMotion({ id: "spin", mirror: true });
    await flush();
    clips.load.mockClear();

    motion.playMotion(null);
    await flush();

    const idleLoads = clips.load.mock.calls.filter(([path]) => path === IDLE_PATH);
    expect(idleLoads.length).toBeGreaterThanOrEqual(1);
    expect(idleLoads.at(-1)?.[3]).toBe(false);
  });
});

describe("createMotionPlayback — a clip override", () => {
  const PREVIEW_PATH = "/motions/custom/twirl.vrma";
  const HAPPY_PATH = "/motions/happy.vrma";
  const DELETED_PATH = "/motions/custom/deleted.vrma";
  const DANCE_DEAD_PATH = "/motions/dance_dead.vrma";
  const DANCE_A_PATH = "/motions/dance_a.vrma";
  const DANCE_B_PATH = "/motions/dance_b.vrma";

  const overrideRegistry: MotionRegistry = {
    ...registry,
    // What the catalog projects for a one-clip place changed to a custom clip whose file is gone.
    happy: {
      vrma_path: DELETED_PATH,
      default_vrma_path: HAPPY_PATH,
      kind: "oneshot",
      loop: false,
      priority: 70,
      interrupt_policy: "replace",
      fade_ms: 0,
    },
    dance: {
      vrma_path: DANCE_A_PATH,
      variants: [DANCE_DEAD_PATH, DANCE_A_PATH, DANCE_B_PATH],
      variant_policy: "sequential",
      kind: "state",
      loop: true,
      priority: 60,
      interrupt_policy: "replace",
      fade_ms: 0,
    },
  };

  it("plays the exact clip a signal names, once", async () => {
    const { motion, vrm } = makePlayback(undefined, overrideRegistry);
    motion.onVrmLoaded(vrm);
    await flush();

    motion.playMotion({ id: "wave", clip: PREVIEW_PATH });
    await flush();
    expect(motion.current()?.vrma_path).toBe(PREVIEW_PATH);

    motion.step({ dt: 1.5 });
    await flush();
    expect(motion.current()?.id).toBe("idle");
  });

  it("returns to the motion that played before the clip once it ends", async () => {
    const { motion, vrm } = makePlayback(undefined, overrideRegistry);
    motion.onVrmLoaded(vrm);
    await flush();
    expect(motion.current()?.vrma_path).toBe(IDLE_PATH);

    const claim = motion.playMotion({ id: "idle", clip: PREVIEW_PATH });
    await flush();
    expect(motion.current()?.vrma_path).toBe(PREVIEW_PATH);

    motion.step({ dt: 1.5 });
    await flush();
    expect([motion.current()?.id, motion.current()?.vrma_path]).toEqual(["idle", IDLE_PATH]);
    expect(claim?.isActive()).toBe(false);
  });

  it("plays the entry's authored clip when the named clip fails to load", async () => {
    const { motion, clips, vrm } = makePlayback(
      async (path) => (path === DELETED_PATH ? null : new THREE.AnimationClip(path, 1, [])),
      overrideRegistry,
    );
    motion.onVrmLoaded(vrm);
    await flush();

    motion.playMotion({ id: "happy", clip: DELETED_PATH });
    await flush();

    expect([motion.current()?.id, motion.current()?.vrma_path]).toEqual(["happy", HAPPY_PATH]);
    expect(clips.load.mock.calls.some(([path]) => path === HAPPY_PATH)).toBe(true);
  });

  it("skips a variant member whose clip failed, so the rotation keeps playing the others", async () => {
    const { motion, clips, vrm } = makePlayback(
      async (path) => (path === DANCE_DEAD_PATH ? null : new THREE.AnimationClip(path, 1, [])),
      overrideRegistry,
    );
    motion.onVrmLoaded(vrm);
    await flush();

    motion.playMotion({ id: "dance" }); // the rotation's first variant is the dead clip
    await flush();
    expect(motion.current()?.id).toBe("idle");

    motion.playMotion({ id: "dance" });
    await flush();
    motion.step({ dt: 1.5 }); // cycle finishes rotate through the remaining members
    await flush();
    motion.step({ dt: 1.5 });
    await flush();

    expect([motion.current()?.id, motion.current()?.vrma_path]).toEqual(["dance", DANCE_B_PATH]);
    expect(clips.load.mock.calls.filter(([path]) => path === DANCE_DEAD_PATH)).toHaveLength(1);
  });
});
