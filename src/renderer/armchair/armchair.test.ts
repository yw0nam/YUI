/** Tests for src/renderer/armchair/armchair.ts on the real motion playback, with stub clips. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { MotionKind, MotionRegistry, ReactionMarkId } from "../../contract";
import { createBoneOffsets } from "../motion/bone-offsets/bone-offsets";
import { createMotionPlayback } from "../motion/playback/motion-playback";
import { createArmchair } from "./armchair";
import type { ArmchairEvent, ArmchairRest } from "./presentation";

/** One-shots last 1 s. */
const CLIP_S = 1;

const motionOf = (id: string, kind: MotionKind, loop = false, priority = 55) => ({
  vrma_path: `/motions/${id}.vrma`,
  kind,
  loop,
  priority,
  interrupt_policy: "replace" as const,
  fade_ms: 0,
});

const registry: MotionRegistry = {
  idle: motionOf("idle", "ambient", true, 0),
  thinking: motionOf("thinking", "state", true, 50),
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
};

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Hips at the authoring model's height times `scale`. */
function makeVrm(scale: number): VRM {
  const scene = new THREE.Group();
  const hips = new THREE.Object3D();
  hips.position.y = 0.8953759 * scale;
  scene.add(hips);
  return {
    scene,
    humanoid: { getNormalizedBoneNode: (name: string) => (name === "hips" ? hips : null) },
  } as unknown as VRM;
}

async function setup(options: { chairFails?: boolean; deadClip?: string } = {}) {
  const scene = new THREE.Scene();
  const surface = new THREE.MeshBasicMaterial();
  const outline = new THREE.MeshBasicMaterial();
  const chair = new THREE.Group();
  chair.add(new THREE.Mesh(new THREE.BoxGeometry(), [surface, outline]));
  const loader = {
    loadAsync: async () => {
      if (options.chairFails) throw new Error("404");
      return { scene: chair } as never;
    },
  };

  const loaded = new Set<string>();
  const clips = {
    load: async (path: string) => new THREE.AnimationClip(path, CLIP_S, []),
    isDead: () => false,
    preload: async (id: string) => {
      if (id !== options.deadClip) loaded.add(id);
    },
    duration: (id: string) => (loaded.has(id) ? CLIP_S : null),
  };
  const log = { debug() {}, info() {}, warn: () => {}, error() {} };
  const warnings: string[] = [];
  const started: [id: string, fadeMs: number][] = [];
  const marks: ReactionMarkId[] = [];
  const events: ArmchairEvent[] = [];

  let armchair: ReturnType<typeof createArmchair> | undefined;
  const motion = createMotionPlayback({
    clips,
    registry,
    heldPosture: () => armchair?.heldPosture() ?? null,
    log,
  });
  armchair = createArmchair({
    scene,
    loader,
    motion,
    clips,
    marks: { showCue: (kind) => marks.push(kind) },
    addRotation: createBoneOffsets().add,
    log: { warn: (msg) => warnings.push(msg) },
  });
  const chairScene = armchair;
  motion.onMotionChange((event) => {
    if (event.type === "started") started.push([event.motion.id, event.motion.fade_ms]);
  });
  chairScene.on((event) => events.push(event));

  let vrm = makeVrm(1);
  const load = (next: VRM) => {
    vrm = next;
    chairScene.onVrmLoaded?.(next);
    motion.onVrmLoaded(next);
  };
  load(vrm);

  /** Frames of 0.1 s, motion before participants as the frame loop steps them. */
  async function run(seconds: number) {
    for (let i = 0; i < Math.round(seconds * 10); i++) {
      motion.step({ dt: 0.1 });
      chairScene.step({ vrm, dt: 0.1, elapsed: 0 });
      await flush();
    }
  }
  const show = (rest: ArmchairRest | null, reducedMotion = false) =>
    chairScene.set(rest === null ? null : { rest, reducedMotion });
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
  }
  const swap = async (scale: number) => {
    chairScene.onVrmDisposed?.();
    motion.onVrmDisposed();
    load(makeVrm(scale));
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
    show,
    rest,
    run,
    swap,
  };
}

const ids = (started: [string, number][]) => started.map(([id]) => id);

describe("createArmchair", () => {
  it("fades the chair in at her size and sits her down into watching", async () => {
    const h = await setup();
    h.show("watch");
    await h.run(0.2);
    const early = h.materials.map((m) => [m.transparent, m.depthWrite, m.opacity < 1]);
    await h.run(4);

    expect(h.started).toEqual([
      ["chair_sit_down", 500],
      ["chair_watch_in", 80],
      ["chair_watch", 80],
    ]);
    expect(early).toEqual([
      [true, true, true],
      [true, true, true],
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
    expect(h.events).toEqual([]);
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
      [],
    ],
    [
      "light_doze",
      "deep_doze",
      [
        ["chair_doze_in_02", 500],
        ["chair_doze_02", 80],
      ],
      ["zzz"],
      [],
    ],
    [
      "light_doze",
      "watch",
      [
        ["chair_wake_01", 400],
        ["chair_watch", 80],
      ],
      ["exclamation"],
      [],
    ],
    [
      "deep_doze",
      "watch",
      [
        ["chair_wake_02", 400],
        ["chair_watch", 80],
      ],
      [],
      [],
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
    expect([h.chairSeen(), h.events]).toEqual([false, ["left"]]);
  });

  it("a cut while watching leaves her standing and fades the chair out", async () => {
    const h = await setup();
    await h.rest("watch");
    h.armchair.cut();
    await h.run(1);

    expect([h.motion.current()?.id, h.chairSeen(), h.events]).toEqual(["idle", false, ["left"]]);
    expect(h.armchair.heldPosture()).toBeNull();
  });

  it("a cut under a covering clip leaves no return to the chair", async () => {
    const h = await setup();
    await h.rest("watch");
    // A previewed clip covers the watch and hands back to it when it ends.
    h.motion.playMotion({ id: "thinking", clip: "/motions/preview.vrma" });
    await h.run(0.3);
    h.armchair.cut();
    await h.run(2);

    expect(h.motion.current()?.id).toBe("idle");
    expect(h.events).toEqual(["left"]);
  });

  it("stands up when the scene ends after a clip took over mid-transition", async () => {
    const h = await setup();
    h.show("watch");
    await h.run(0.5);
    h.motion.playMotion({ id: "thinking" });
    await h.run(2);
    h.show(null);
    await h.run(2);

    expect(h.events).toEqual(["left"]);
  });

  it("seats the next VRM at its own size in the watching pose", async () => {
    const h = await setup();
    h.show("watch");
    await h.run(0.5);
    await h.swap(1.2);
    await h.run(2);

    expect(h.motion.current()?.id).toBe("chair_watch");
    expect(h.chair.scale.x).toBeCloseTo(0.984, 5);
    expect(h.events).toEqual([]);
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
});
