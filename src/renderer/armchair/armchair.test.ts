/** Tests for src/renderer/armchair/armchair.ts on the real motion playback, with stub clips. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import shipped from "../../../configs/motions.json";
import type { MotionKind, MotionRegistry, ReactionMarkId } from "../../contract";
import type { RenderEmotionSignal } from "../expression/emotion-resolver";
import { createBoneOffsets } from "../motion/bone-offsets/bone-offsets";
import { createMotionPlayback } from "../motion/playback/motion-playback";
import { createArmchair } from "./armchair";
import { ARMCHAIR_ROOT_AT } from "./armchair-model";
import type { ArmchairEvent, ArmchairPresentation, ArmchairRest } from "./presentation";

/** One-shots last 1 s. */
const CLIP_S = 1;

const realRegistry = shipped as unknown as MotionRegistry;

const motionOf = (id: string, kind: MotionKind, loop = false, priority = 55) => ({
  vrma_path: `/motions/${id}.vrma`,
  kind,
  loop,
  priority,
  interrupt_policy: "replace" as const,
  fade_ms: 0,
  grounded: true,
});

const registry: MotionRegistry = {
  idle: motionOf("idle", "ambient", true, 0),
  wave: motionOf("wave", "oneshot", false, 70),
  window_sit: realRegistry.window_sit!,
  chair_sit_down: motionOf("chair_sit_down", "oneshot"),
  chair_watch_in: motionOf("chair_watch_in", "oneshot"),
  chair_watch: motionOf("chair_watch", "state", true),
  chair_doze_in_01: motionOf("chair_doze_in_01", "oneshot"),
  chair_doze_01: motionOf("chair_doze_01", "reactive", true),
  chair_wake_01: motionOf("chair_wake_01", "oneshot"),
  chair_doze_in_02: motionOf("chair_doze_in_02", "oneshot"),
  chair_doze_02: motionOf("chair_doze_02", "reactive", true),
  chair_wake_02: motionOf("chair_wake_02", "oneshot"),
  chair_stand_up: motionOf("chair_stand_up", "oneshot"),
  tool_sit_pull: realRegistry.tool_sit_pull!,
  tool_sit_tap: realRegistry.tool_sit_tap!,
};

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Hips at the authoring model's height times `scale`, and a left arm 0.8 of AvatarSample_A's, bent near the armrest. */
function makeVrm(scale: number): VRM {
  const scene = new THREE.Group();
  const bones: Record<string, THREE.Object3D> = {};
  const add = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => {
    const bone = new THREE.Object3D();
    bone.position.set(x, y, z);
    parent.add(bone);
    bones[name] = bone;
    return bone;
  };
  add("hips", scene, 0, 0.8953759 * scale, 0);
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

async function setup(
  options: {
    chairFails?: boolean;
    deadClip?: string;
    durations?: Record<string, number>;
    registry?: MotionRegistry;
    /** Holds each chair file load until it is released. */
    holdChair?: boolean;
    /** How large the model is against the authoring model. */
    scale?: number;
    /** How far the grounding has lifted the model to stand its soles on the floor. */
    lift?: number;
    /** The faces held as she wakes; the shipped faces by default. */
    wakeFaces?: ArmchairPresentation["wakeFaces"];
  } = {},
) {
  const wakeFaces = options.wakeFaces ?? { light: "surprised", deep: "sleepy" };
  const lengthOf = (id: string) => options.durations?.[id] ?? CLIP_S;
  const scene = new THREE.Scene();
  const surface = new THREE.MeshBasicMaterial();
  const outline = new THREE.MeshBasicMaterial();
  const chair = new THREE.Group();
  chair.add(new THREE.Mesh(new THREE.BoxGeometry(), [surface, outline]));
  const releases: (() => void)[] = [];
  const loader = {
    loadAsync: async () => {
      if (options.holdChair) await new Promise<void>((resolve) => releases.push(resolve));
      if (options.chairFails) throw new Error("404");
      return { scene: chair } as never;
    },
  };

  const loaded = new Set<string>();
  const loads: unknown[][] = [];
  const clips = {
    load: async (path: string, ...flags: unknown[]) => {
      loads.push([path, ...flags]);
      return new THREE.AnimationClip(
        path,
        lengthOf(path.slice("/motions/".length, -".vrma".length)),
        [],
      );
    },
    isDead: () => false,
    preload: async (id: string) => {
      if (id !== options.deadClip) loaded.add(id);
    },
    duration: (id: string) => (loaded.has(id) ? lengthOf(id) : null),
  };
  const log = { debug() {}, info() {}, warn: () => {}, error() {} };
  const warnings: string[] = [];
  const started: [id: string, fadeMs: number][] = [];
  const marks: ReactionMarkId[] = [];
  const events: ArmchairEvent[] = [];
  const faceCalls: RenderEmotionSignal[] = [];
  const faceReleases: (number | undefined)[] = [];
  const expression = {
    showIfResting: (signal: RenderEmotionSignal) => {
      faceCalls.push(signal);
      return {
        release: (revealMs?: number) => {
          faceReleases.push(revealMs);
        },
        releaseAfterHold: () => {},
      };
    },
  };

  const offsets = createBoneOffsets();

  let armchair: ReturnType<typeof createArmchair> | undefined;
  const motion = createMotionPlayback({
    clips,
    registry: options.registry ?? registry,
    heldPosture: () => armchair?.heldPosture() ?? null,
    log,
  });
  armchair = createArmchair({
    scene,
    loader,
    motion,
    clips,
    marks: { showCue: (kind) => marks.push(kind) },
    addRotation: offsets.add,
    expression,
    log: { warn: (msg) => warnings.push(msg) },
  });
  const chairScene = armchair;
  motion.onMotionChange((event) => {
    if (event.type === "started") started.push([event.motion.id, event.motion.fade_ms]);
  });
  chairScene.on((event) => events.push(event));

  let vrm = makeVrm(options.scale ?? 1);
  let lift = options.lift ?? 0;
  vrm.scene.position.y = lift;
  const load = (next: VRM) => {
    vrm = next;
    chairScene.onVrmLoaded?.(next);
    motion.onVrmLoaded(next);
  };
  load(vrm);

  /** Metres from the left wrist to where `chair_watch` rests it, as the frame is drawn. */
  let miss = 0;
  const armrest = new THREE.Vector3(0.276, 0.5822, -0.2223);
  /** Frames of `dt`, motion before participants as the frame loop steps them; `drawn` reads each one. */
  async function run(seconds: number, dt = 0.1, drawn?: (missM: number) => void) {
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      motion.step({ dt });
      // The grounding lifts the model by the grounded share of the pose, before the armchair steps.
      vrm.scene.position.y = lift * motion.groundedWeight();
      chairScene.step({ vrm, dt, elapsed: 0 });
      const hand = vrm.humanoid.getNormalizedBoneNode("leftHand")!;
      miss = hand.getWorldPosition(new THREE.Vector3()).distanceTo(armrest);
      drawn?.(miss);
      offsets.restore();
      await flush();
    }
  }
  const show = (rest: ArmchairRest | null, reducedMotion = false, turnSinceDoze = false) =>
    chairScene.set(rest === null ? null : { rest, reducedMotion, turnSinceDoze, wakeFaces });
  /** Seats her and lets the scene reach `rest`, then forgets what that played. */
  async function rest(at: ArmchairRest) {
    show("watch");
    await run(4);
    if (at !== "watch") {
      show("light_doze");
      await run(3);
    }
    if (at === "deep_doze") {
      show("deep_doze");
      await run(3);
    }
    started.length = 0;
    marks.length = 0;
    events.length = 0;
  }
  const release = async (load: number) => {
    releases[load]!();
    await flush();
  };
  const swap = async (scale: number, nextLift = 0) => {
    // A swapped model has none of the clips of the one before.
    loaded.clear();
    chairScene.onVrmDisposed?.();
    motion.onVrmDisposed();
    lift = nextLift;
    const next = makeVrm(scale);
    next.scene.position.y = lift;
    load(next);
    await flush();
  };
  const chairSeen = () => scene.children.includes(chair) && chair.visible;

  await flush();
  started.length = 0;
  return {
    armchair: chairScene,
    motion,
    chair,
    chairSeen,
    materials: [surface, outline],
    started,
    marks,
    events,
    warnings,
    faceCalls,
    faceReleases,
    show,
    rest,
    run,
    swap,
    release,
    loaded,
    loads,
  };
}

const ids = (started: [string, number][]) => started.map(([id]) => id);

describe("createArmchair", () => {
  it("fades the chair in at her size and sits her down into watching", async () => {
    const h = await setup();
    h.show("watch");
    await h.run(0.2);
    const early = h.materials.map((m) => [m.transparent, m.opacity < 1]);
    await h.run(4);

    expect(h.started).toEqual([
      ["chair_sit_down", 500],
      ["chair_watch_in", 80],
      ["chair_watch", 80],
    ]);
    expect(early).toEqual([
      [true, true],
      [true, true],
    ]);
    expect(h.materials.map((m) => [m.transparent, m.opacity])).toEqual([
      [false, 1],
      [false, 1],
    ]);
    expect([h.chairSeen(), h.chair.scale.x, ...h.chair.position.toArray()]).toEqual([
      true,
      0.82,
      0,
      0,
      -0.394,
    ]);
    expect(h.events).toEqual(["sat"]);
  });

  it.each([
    [
      "watch",
      "light_doze",
      [
        ["chair_doze_in_01", 400],
        ["chair_doze_01", 80],
      ],
      ["zzz"],
      ["light_doze"],
    ],
    [
      "light_doze",
      "deep_doze",
      [
        ["chair_doze_in_02", 500],
        ["chair_doze_02", 80],
      ],
      ["zzz"],
      ["deep_doze"],
    ],
    [
      "light_doze",
      "watch",
      [
        ["chair_wake_01", 400],
        ["chair_watch", 80],
      ],
      ["exclamation"],
      ["awake"],
    ],
    [
      "deep_doze",
      "watch",
      [
        ["chair_wake_02", 400],
        ["chair_watch", 80],
      ],
      [],
      ["awake"],
    ],
    [
      "watch",
      null,
      [
        ["chair_stand_up", 400],
        ["idle", 0],
      ],
      [],
      ["left"],
    ],
    [
      "light_doze",
      null,
      [
        ["chair_stand_up", 500],
        ["idle", 0],
      ],
      [],
      ["left"],
    ],
    [
      "deep_doze",
      null,
      [
        ["chair_wake_02", 400],
        ["chair_stand_up", 80],
        ["idle", 0],
      ],
      [],
      ["left"],
    ],
  ] as const)("goes from %s to %s", async (from, to, started, marks, events) => {
    const h = await setup();
    await h.rest(from);
    h.show(to);
    await h.run(4);

    expect(h.started).toEqual(started);
    expect(h.marks).toEqual(marks);
    expect(h.events).toEqual(events);
    expect(h.chairSeen()).toBe(to !== null);
  });

  it.each([
    [null, ["chair_sit_down", "chair_stand_up", "idle"]],
    ["light_doze", ["chair_sit_down", "chair_watch_in", "chair_doze_in_01", "chair_doze_01"]],
  ] as const)("finishes the sit-down before taking up %s, the latest ask", async (next, played) => {
    const h = await setup();
    h.show("watch");
    await h.run(0.5);
    h.show("deep_doze");
    h.show(next);
    await h.run(5);

    expect(ids(h.started)).toEqual(played);
  });

  it.each([
    ["a turn", true, ["chair_watch", "chair_watch"]],
    ["a press", false, ["chair_wake_01", "chair_watch"]],
  ])("woken from the light doze by %s, plays at 2.5 s and after the 5 s clip", async (_by, turn, played) => {
    const h = await setup({ durations: { chair_wake_01: 5 } });
    await h.rest("light_doze");
    h.show("watch");
    await h.run(1);
    h.show("watch", false, turn);
    await h.run(1.5);
    const midway = h.motion.current()?.id;
    await h.run(3);

    expect([midway, h.motion.current()?.id]).toEqual(played);
    expect(ids(h.started)).toEqual(["chair_wake_01", "chair_watch"]);
  });

  it.each([
    { depth: "light_doze" as const, clip: "chair_wake_01", awakeS: 0.5 },
    { depth: "deep_doze" as const, clip: "chair_wake_02", awakeS: 1.1 },
  ])("reports $depth at its loop, then awake once $clip opens her eyes, before watching", async ({
    depth,
    clip,
    awakeS,
  }) => {
    const h = await setup({ durations: { [clip]: awakeS + 1 } });
    await h.rest(depth === "deep_doze" ? "light_doze" : "watch");
    h.events.length = 0;
    h.started.length = 0;
    h.marks.length = 0;
    h.show(depth);
    await h.run(3);
    const dozeEvents = [...h.events];

    h.events.length = 0;
    h.started.length = 0;
    h.show("watch");
    await h.run(awakeS - 0.2);
    const early = { events: [...h.events], started: ids(h.started) };
    await h.run(0.4);
    const opened = { events: [...h.events], started: ids(h.started) };
    await h.run(3);

    expect(dozeEvents).toEqual([depth]);
    expect(early).toEqual({ events: [], started: [clip] });
    expect(opened).toEqual({ events: ["awake"], started: [clip] });
    expect(h.events).toEqual(["awake"]);
    expect(ids(h.started)).toEqual([clip, "chair_watch"]);
  });

  it.each([
    { from: "light_doze" as const, events: ["light_doze", "deep_doze", "awake"] },
    { from: "watch" as const, events: ["deep_doze", "awake"] },
  ])("emits deep_doze at the deep nod's end, then awake, when watching was asked during it from $from", async ({
    from,
    events,
  }) => {
    const h = await setup({ durations: { chair_wake_02: 2 } });
    await h.rest("watch");
    h.events.length = 0;
    h.show(from);
    await h.run(3);
    h.show("deep_doze");
    while (h.motion.current()?.id !== "chair_doze_in_02") await h.run(0.1);
    await h.run(0.2);
    h.show("watch");
    await h.run(4);

    expect(h.events).toEqual(events);
  });

  it("reports awake when reduced motion turns on during a doze", async () => {
    const h = await setup();
    await h.rest("light_doze");
    h.events.length = 0;
    h.show("watch", true);
    await h.run(1);

    expect([h.events, ids(h.started)]).toEqual([["awake"], ["chair_watch"]]);
  });

  it("marks zzz again every 30 s of a doze", async () => {
    const h = await setup();
    await h.rest("watch");
    h.show("light_doze");
    await h.run(62);

    expect(h.marks).toEqual(["zzz", "zzz", "zzz"]);
  });

  it("shows the chair and the watching pose at once under reduced motion, and removes both at once", async () => {
    const h = await setup();
    h.show("watch", true);
    await h.run(0.3);
    const sat = [...h.started];
    const shown = [h.chairSeen(), h.materials[0]!.opacity];
    h.show(null);

    expect(sat).toEqual([["chair_watch", 0]]);
    expect(shown).toEqual([true, 1]);
    expect(ids(h.started)).toEqual(["chair_watch", "idle"]);
    expect([h.chairSeen(), h.events]).toEqual([false, ["sat", "left"]]);
  });

  it("returns to idle with no fade when the scene ends under reduced motion", async () => {
    const h = await setup({ registry: realRegistry });
    h.show("watch", true);
    await h.run(0.3);
    h.show(null);

    expect(h.started.at(-1)).toEqual(["idle", 0]);
  });

  it.each([
    "a doze loop",
    "the one-shot into it",
  ])("goes to the watching pose alone when reduced motion comes on during %s", async (during) => {
    const h = await setup();
    await h.rest("watch");
    h.show("light_doze");
    await h.run(during === "a doze loop" ? 3 : 0.5);
    h.started.length = 0;
    h.marks.length = 0;
    h.show("watch", true);
    await h.run(2);

    expect([h.started, h.marks]).toEqual([[["chair_watch", 0]], []]);
  });

  it("a cut while watching leaves her standing and fades the chair out", async () => {
    const h = await setup();
    await h.rest("watch");
    h.armchair.cut();
    await h.run(1);

    expect([h.motion.current()?.id, h.chairSeen(), h.events]).toEqual(["idle", false, ["left"]]);
    expect(h.armchair.heldPosture()).toBeNull();
  });

  it("a cut at once leaves her standing with no fade", async () => {
    const h = await setup();
    await h.rest("watch");

    h.armchair.cut(true);

    expect([h.chairSeen(), h.armchair.heldPosture(), h.events]).toEqual([false, null, ["left"]]);
    expect(h.started.at(-1)).toEqual(["idle", 0]);
  });

  it("a cut at once during the chair's fade-out drops it at once", async () => {
    const h = await setup();
    await h.rest("watch");
    h.armchair.cut();
    await h.run(0.1);
    expect(h.chairSeen()).toBe(true);

    h.armchair.cut(true);

    expect(h.chairSeen()).toBe(false);
  });

  it("a cut under a covering clip leaves no return to the chair", async () => {
    const h = await setup();
    await h.rest("watch");
    // A previewed clip covers the watch and hands back to it when it ends.
    h.motion.playMotion({ id: "window_sit", clip: "/motions/preview.vrma" });
    await h.run(0.3);
    expect(h.motion.current()?.id).toBe("window_sit");
    h.armchair.cut();
    await h.run(2);

    expect(h.motion.current()?.id).toBe("idle");
    expect(h.events).toEqual(["left"]);
  });

  it("stands up when the scene ends after a clip took over mid-transition", async () => {
    const h = await setup();
    h.show("watch");
    await h.run(0.5);
    h.motion.playMotion({ id: "window_sit" });
    await h.run(2);
    h.show(null);
    await h.run(2);

    expect(h.events).toEqual(["sat", "left"]);
  });

  it("seats the next VRM at its own size in the watching pose", async () => {
    const h = await setup();
    h.show("watch");
    await h.run(0.5);
    await h.swap(1.2);
    await h.run(2);

    expect(h.motion.current()?.id).toBe("chair_watch");
    expect(h.loaded.size).toBe(10);
    expect(h.chair.scale.x).toBeCloseTo(0.984, 5);
    expect(h.events).toEqual(["sat"]);
  });

  it("keeps the wrist on the armrest on every frame as one chair clip hands over to the next", async () => {
    const h = await setup({
      durations: { chair_sit_down: 3, chair_watch_in: 2, chair_watch: 9 },
    });
    h.show("watch");
    const misses: number[] = [];
    await h.run(5.4, 1 / 60, (miss) => {
      const id = h.motion.current()?.id;
      const timeS = h.motion.currentTime();
      // Only the last part of `chair_watch_in` and the start of the watch rest on that point.
      if (id === "chair_watch_in" && (timeS === null || timeS < 1.5)) return;
      if (id === "chair_watch_in" || id === "chair_watch") misses.push(miss);
    });

    expect(h.motion.current()?.id).toBe("chair_watch");
    expect(misses.length).toBeGreaterThan(30);
    expect(Math.max(...misses)).toBeLessThan(0.005);
  });

  it.each([
    ["while she watches", null],
    ["as a tool clip begins", { id: "tool_sit_pull" }],
  ])("lets the wrist off the armrest over the chair's fade after a cut %s", async (_when, clip) => {
    const h = await setup();
    await h.rest("watch");
    if (clip) h.motion.playMotion(clip);
    await flush();
    const misses: number[] = [];
    await h.run(0.05, 1 / 60, (miss) => misses.push(miss));
    h.armchair.cut();
    await h.run(0.5, 1 / 60, (miss) => misses.push(miss));

    const total = misses.at(-1)! - misses[0]!;
    const steps = misses.slice(1).map((miss, i) => miss - misses[i]!);
    expect(total).toBeGreaterThan(0.02);
    expect(Math.max(...steps)).toBeLessThan(total / 2);
  });

  it("keeps the chair away until a clip that holds her body is over", async () => {
    const h = await setup();
    h.motion.playMotion({ id: "wave" });
    h.show("watch");
    await h.run(0.5);
    const early = [h.chairSeen(), [...h.events]];
    await h.run(1);

    expect(early).toEqual([false, []]);
    expect(h.events).toEqual(["sat"]);
    expect(ids(h.started)).toEqual(["wave", "idle", "chair_sit_down"]);
  });

  /** Where the hips of a tool clip that starts now are placed. */
  async function pointOfToolClip(h: Awaited<ReturnType<typeof setup>>) {
    h.motion.playMotion({ id: "tool_sit_pull" });
    await h.run(0.5);
    const load = h.loads.filter(([path]) => path === "/motions/tool_sit_pull.vrma").at(-1);
    return load?.[4] as { y: number; z: number };
  }

  it("places a tool clip at the lift of the model she swapped to", async () => {
    const h = await setup();
    await h.rest("watch");
    const before = await pointOfToolClip(h);

    await h.swap(1, 0.02);
    await h.run(2);

    expect((await pointOfToolClip(h)).y - before.y).toBeCloseTo(0.02, 6);
  });

  it("reads the lift only once a fade from a clip that is not grounded is over", async () => {
    const chair_sit_down = { ...registry.chair_sit_down!, grounded: false };
    const level = await setup();
    await level.rest("watch");
    const lifted = await setup({ lift: 0.02, registry: { ...registry, chair_sit_down } });
    lifted.show("watch");
    await lifted.run(2.5, 1 / 60);

    const points = [await pointOfToolClip(level), await pointOfToolClip(lifted)];
    expect(points[1]!.y - points[0]!.y).toBeCloseTo(0.02, 6);
  });

  it("grows a tool clip's point with the model's size and adds the model's lift", async () => {
    const place = async (options: { scale?: number; lift?: number }) => {
      const h = await setup(options);
      await h.rest("watch");
      h.motion.playMotion({ id: "tool_sit_pull" });
      await h.run(0.5);
      const playing = h.motion.current()?.id;
      const placed = h.loads.filter(([path]) => path === "/motions/tool_sit_pull.vrma").at(-1);
      await h.run(1);
      return {
        playing,
        point: placed?.[4] as { y: number; z: number },
        back: h.motion.current()?.id,
      };
    };
    const base = await place({});
    const bigger = await place({ scale: 1.2 });
    const lifted = await place({ scale: 1.2, lift: 0.02 });

    // Its own case ties this point to the clip file.
    expect(base.point).toEqual(ARMCHAIR_ROOT_AT);
    expect([bigger.point.y, bigger.point.z]).toEqual([
      expect.closeTo(base.point.y * 1.2, 6),
      expect.closeTo(base.point.z * 1.2, 6),
    ]);
    expect([lifted.point.y, lifted.point.z]).toEqual([
      expect.closeTo(bigger.point.y + 0.02, 6),
      expect.closeTo(bigger.point.z, 6),
    ]);
    expect([base, bigger, lifted].map(({ playing, back }) => [playing, back])).toEqual([
      ["tool_sit_pull", "chair_watch"],
      ["tool_sit_pull", "chair_watch"],
      ["tool_sit_pull", "chair_watch"],
    ]);
  });

  it.each<[string, "up" | ArmchairRest, ArmchairRest | null, string]>([
    ["sits down", "up", "watch", "chair_sit_down"],
    ["dozes", "light_doze", "light_doze", "chair_doze_01"],
    ["wakes", "light_doze", "watch", "chair_wake_01"],
    ["stands up", "watch", null, "chair_stand_up"],
  ])("refuses a tool clip while she %s", async (_beat, from, asked, playing) => {
    const h = await setup();
    if (from !== "up") await h.rest(from);
    h.show(asked);
    await h.run(0.5);

    const claim = h.motion.playMotion({ id: "tool_sit_pull" });

    expect([claim, h.motion.current()?.id]).toEqual([null, playing]);
  });

  it("a cut under a looping tool clip leaves her in idle", async () => {
    const h = await setup();
    await h.rest("watch");
    h.motion.playMotion({ id: "tool_sit_tap" });
    await h.run(0.3);
    const playing = h.motion.current()?.id;
    h.armchair.cut();
    await h.run(1);

    expect([playing, h.motion.current()?.id, h.chairSeen(), h.events]).toEqual([
      "tool_sit_tap",
      "idle",
      false,
      ["left"],
    ]);
  });

  it("lets the wrist leave the armrest over 6 frames when a tool clip takes over, and puts it back when she watches again", async () => {
    const h = await setup({ durations: { chair_watch: 9 } });
    await h.rest("watch");
    let resting = 0;
    await h.run(1 / 30, 1 / 30, (miss) => {
      resting = miss;
    });
    h.motion.playMotion({ id: "tool_sit_pull" });
    await flush();
    const misses: number[] = [];
    await h.run(6 / 30, 1 / 30, (miss) => misses.push(miss));
    const steps = [misses[0]! - resting, ...misses.slice(1).map((miss, i) => miss - misses[i]!)];
    const total = misses.at(-1)! - resting;
    expect(total).toBeGreaterThan(0.05);
    expect(Math.max(...steps)).toBeLessThan(total / 3);

    h.motion.playMotion({ id: "tool_sit_tap" });
    await flush();
    await h.run(3 / 30, 1 / 30, (miss) => expect(miss).toBeCloseTo(misses.at(-1)!, 4));
    h.motion.finishMotion("tool_sit_tap");

    let back = 1;
    await h.run(0.5, 0.1, (miss) => {
      back = miss;
    });
    expect(h.motion.current()?.id).toBe("chair_watch");
    expect(back).toBeLessThan(0.005);
  });

  it("keeps a hand let go off the armrest when a looping tool clip wraps", async () => {
    const h = await setup();
    await h.rest("watch");
    h.motion.playMotion({ id: "tool_sit_tap" });
    await flush();
    const misses: number[] = [];
    await h.run(2, 1 / 30, (miss) => misses.push(miss));

    expect(Math.min(...misses.slice(8))).toBeGreaterThan(0.1);
  });

  it.each([
    3, 5,
  ])("takes the armrest again without a jump when a tool clip ends after %i frames", async (frames) => {
    const h = await setup({ durations: { chair_watch: 9 } });
    await h.rest("watch");
    const misses: number[] = [];
    await h.run(1 / 30, 1 / 30, (miss) => misses.push(miss));
    h.motion.playMotion({ id: "tool_sit_pull" });
    await flush();
    await h.run(frames / 30, 1 / 30, (miss) => misses.push(miss));
    h.motion.finishMotion("tool_sit_pull");
    await flush();
    await h.run(8 / 30, 1 / 30, (miss) => misses.push(miss));

    const steps = misses.slice(1).map((miss, i) => Math.abs(miss - misses[i]!));
    expect(Math.max(...steps)).toBeLessThan(0.06);
    expect(misses.at(-1)).toBeLessThan(0.005);
  });

  it("returns to the watching pose after a replaced registry put another state clip on her", async () => {
    const h = await setup();
    await h.rest("watch");
    h.motion.playMotion({ id: "window_sit" });
    await flush();
    h.motion.setRegistry(registry);
    const covered = h.motion.current()?.id;
    await h.run(0.5);

    expect([covered, h.motion.current()?.id]).toEqual(["window_sit", "chair_watch"]);
  });

  it("returns to the doze asked after the motion registry is replaced", async () => {
    const h = await setup();
    await h.rest("light_doze");
    h.motion.setRegistry(registry);
    await h.run(3);

    expect(h.motion.current()?.id).toBe("chair_doze_01");
  });

  it("stands her up after a registry replaced during the first sit-down", async () => {
    const h = await setup();
    h.show("watch");
    await h.run(0.5);
    h.motion.setRegistry(registry);
    await h.run(2);
    h.show(null);
    await h.run(2);

    expect(h.events).toEqual(["sat", "left"]);
  });

  it("sits in the chair again when a previewed clip over the sit-down is over", async () => {
    const h = await setup({ registry: realRegistry });
    h.show("watch");
    await h.run(0.5);
    h.motion.playMotion({ id: "window_sit", clip: "/motions/preview.vrma" });
    await h.run(3);

    expect(h.motion.current()?.id).toBe("chair_watch");
  });

  it("shows a clip, not her rest pose, on a model swapped in during the first sit-down", async () => {
    const h = await setup();
    h.show("watch");
    await h.run(0.5);
    await h.swap(1.2);

    expect(h.motion.current()?.id).toBe("idle");
  });

  it("stops the doze loop on a cut", async () => {
    const h = await setup();
    await h.rest("light_doze");
    h.armchair.cut();
    await h.run(1);

    expect(h.motion.current()?.id).toBe("idle");
  });

  it("seats her again, with no leave, when asked while she stands up", async () => {
    const h = await setup();
    await h.rest("watch");
    h.show(null);
    await h.run(0.5);
    h.show("watch");
    await h.run(4);

    expect(ids(h.started)).toEqual([
      "chair_stand_up",
      "chair_sit_down",
      "chair_watch_in",
      "chair_watch",
    ]);
    expect(h.events).toEqual([]);
  });

  it("does not seat her when the chair loads after a cut", async () => {
    const h = await setup({ holdChair: true });
    h.show("watch");
    await h.run(0.2);
    h.armchair.cut();
    await h.release(0);
    await h.run(1);

    expect([h.events, ids(h.started), h.armchair.heldPosture()]).toEqual([["left"], [], null]);
  });

  it("does not seat her from a load begun for the model before", async () => {
    const h = await setup({ holdChair: true });
    h.show("watch");
    await h.run(0.2);
    await h.swap(1.2);
    await h.release(0);
    const early = [...h.events];
    await h.run(1);

    expect([early, h.events]).toEqual([[], ["sat"]]);
  });

  it("returns to the doze asked on a model swapped in while she dozes", async () => {
    const h = await setup();
    await h.rest("light_doze");
    await h.swap(1.2);
    await h.run(3);

    expect(h.motion.current()?.id).toBe("chair_doze_01");
  });

  it.each([
    ["the chair file", { chairFails: true }],
    ["a clip", { deadClip: "chair_doze_02" }],
  ])("reports failed once and leaves her standing when %s does not load", async (_what, options) => {
    const h = await setup(options);
    h.show("watch");
    await h.run(2);

    expect(h.events).toEqual(["failed"]);
    expect(h.warnings).toHaveLength(1);
    expect([h.motion.current()?.id, h.armchair.heldPosture()]).toEqual(["idle", null]);
  });

  /** Sits her in the deep doze, wakes her into the watch rest, and returns with the drowsy face held. */
  async function wakeDrowsy() {
    const h = await setup();
    await h.rest("deep_doze");
    h.show("watch");
    await h.run(2, 0.5);
    return h;
  }

  it("holds a lingering sleepy face for 3.5 s after the deep wake settles into watching, then reveals it over 2 s", async () => {
    const h = await setup();
    await h.rest("deep_doze");
    h.show("watch");
    // The wake ends on frame 3; the join loads before the first live watch frame.
    await h.run(1.5, 0.5);
    expect(h.faceCalls).toEqual([{ id: "sleepy", variant: 0, transition_ms: 0 }]);
    expect(h.faceReleases).toEqual([]);

    for (let live = 1; live <= 6; live++) {
      await h.run(0.5, 0.5);
      expect(h.faceReleases).toEqual([]);
    }
    await h.run(0.5, 0.5);
    expect(h.faceReleases).toEqual([2000]);
  });

  it.each([
    ["a turn, asleep", true, "light_doze"],
    ["a press, asleep", false, "light_doze"],
    ["a turn, while she still nods off", true, "nodding"],
  ] as const)("shows a surprised face from 0.2 s to 2 s when the light wake follows %s", async (_by, turnSinceDoze, from) => {
    const h = await setup({ durations: { chair_wake_01: 5 } });
    await h.rest(from === "nodding" ? "watch" : from);
    if (from === "nodding") {
      h.show("light_doze");
      await h.run(0.5);
    }
    h.show("watch", false, turnSinceDoze);
    while (h.motion.current()?.id !== "chair_wake_01") await h.run(0.1);
    // The face starts at 0.2 s of the clip and ends at 2 s, where a wake by a turn moves her to watching.
    const seen: [string[], (number | undefined)[]][] = [];
    for (const seconds of [0.15, 0.2, 1.55, 0.3, 3]) {
      await h.run(seconds, 0.05);
      seen.push([h.faceCalls.map((face) => face.id), [...h.faceReleases]]);
    }

    expect(seen).toEqual([
      [[], []],
      [["surprised"], []],
      [["surprised"], []],
      [["surprised"], [400]],
      [["surprised"], [400]],
    ]);
  });

  it.each([
    [
      "curious from the light doze",
      "light_doze",
      { light: "curious", deep: "sleepy" },
      [{ id: "curious" }],
    ],
    [
      "nothing from the light doze with none set",
      "light_doze",
      { light: null, deep: "sleepy" },
      [],
    ],
    [
      "happy from the deep doze",
      "deep_doze",
      { light: "surprised", deep: "happy" },
      [{ id: "happy", variant: 0, transition_ms: 0 }],
    ],
    [
      "nothing from the deep doze with none set",
      "deep_doze",
      { light: "surprised", deep: null },
      [],
    ],
  ] as const)("wakes with %s", async (_case, from, wakeFaces, shown) => {
    const h = await setup({ wakeFaces });
    await h.rest(from);
    h.show("watch");
    await h.run(2, 0.5);

    expect(h.faceCalls).toEqual(shown);
  });

  it("does not hold a lingering face when the Focus ends during the deep doze", async () => {
    const h = await setup();
    await h.rest("deep_doze");
    h.show(null);
    await h.run(2, 0.5);

    expect([h.faceCalls, h.faceReleases]).toEqual([[], []]);
  });

  it.each([
    ["the Focus ends", "focus-end", 250],
    ["she is cut from the chair", "cut", 250],
    ["she starts to doze again", "doze", 250],
    ["another clip starts over watching", "clip", 250],
    ["reduced motion comes on", "reduced-motion", 0],
    ["the model is disposed", "model-disposed", 0],
    ["the armchair is disposed", "dispose", 0],
  ] as const)("releases the lingering face when %s", async (_case, kind, revealMs) => {
    const h = await wakeDrowsy();
    if (kind === "focus-end") h.show(null);
    else if (kind === "cut") h.armchair.cut();
    else if (kind === "doze") h.show("light_doze");
    else if (kind === "clip") h.motion.playMotion({ id: "tool_sit_pull" });
    else if (kind === "reduced-motion") h.show("watch", true);
    else if (kind === "model-disposed") await h.swap(1.2);
    else h.armchair.dispose();

    expect(h.faceReleases).toEqual([revealMs]);
  });
});
