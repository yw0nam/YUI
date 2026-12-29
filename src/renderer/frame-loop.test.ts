import { type VRM, VRMSpringBoneJoint, VRMSpringBoneManager } from "@pixiv/three-vrm";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "../logger";
import { createFrameLoop } from "./frame-loop";
import { createBoneOffsets } from "./motion/bone-offsets/bone-offsets";
import type { BoneOffsetFn, TickFn } from "./types";
import type { VrmParticipant } from "./vrm-participant";

const FRAME_MS = 1000 / 60;

interface Harness {
  order: string[];
  loop: ReturnType<typeof createFrameLoop>;
  hooks: Set<TickFn>;
  offsetHooks: Set<BoneOffsetFn>;
  faceBlink: { step(): void; restore(): void };
  dts: number[];
  log: Logger;
  setConverging(on: boolean): void;
  setVisibility(state: "visible" | "hidden"): void;
}

function setup(): Harness {
  const order: string[] = [];
  const dts: number[] = [];
  let converging = false;
  let visibility: "visible" | "hidden" = "visible";
  const listeners = new Set<() => void>();
  vi.stubGlobal("document", {
    get visibilityState() {
      return visibility;
    },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  });
  const vrm = {
    update: (dt: number) => {
      order.push("vrm.update");
      dts.push(dt);
    },
  } as unknown as VRM;
  const participants: VrmParticipant[] = [
    { step: () => order.push("participant"), isConverging: () => converging },
  ];
  const hooks = new Set<TickFn>();
  const offsetHooks = new Set<BoneOffsetFn>();
  const log = { error: vi.fn(), info: vi.fn() } as unknown as Logger;
  const faceBlink = {
    step: () => order.push("faceBlink"),
    restore: () => order.push("faceBlink.restore"),
  };
  const loop = createFrameLoop({
    participants,
    faceBlink,
    motion: { isConverging: () => false, step: () => order.push("motion") },
    rig: { isConverging: () => false, step: () => order.push("rig") },
    rootYaw: { isConverging: () => false, step: () => order.push("rootYaw") },
    tickHooks: hooks,
    offsetHooks,
    boneOffsets: { add: () => {}, restore: () => order.push("restore") },
    getVrm: () => vrm,
    render: () => order.push("render"),
    log,
  });
  return {
    order,
    loop,
    hooks,
    offsetHooks,
    faceBlink,
    dts,
    log,
    setConverging: (on) => {
      converging = on;
    },
    setVisibility: (state) => {
      visibility = state;
      for (const fn of listeners) fn();
    },
  };
}

const xDeg = (deg: number) =>
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (deg * Math.PI) / 180);

function stubVisibleDocument(): void {
  vi.stubGlobal("document", {
    visibilityState: "visible",
    addEventListener: () => {},
    removeEventListener: () => {},
  });
}

/** A head bone under a root whose 0.5 s clip turns it about x from `fromDeg` to `toDeg` and holds there. */
function holdHead(fromDeg: number, toDeg: number) {
  const root = new THREE.Object3D();
  const head = new THREE.Object3D();
  head.name = "head";
  root.add(head);
  const clip = new THREE.AnimationClip("hold", 0.5, [
    new THREE.QuaternionKeyframeTrack(
      "head.quaternion",
      [0, 0.5],
      [...xDeg(fromDeg).toArray(), ...xDeg(toDeg).toArray()],
    ),
  ]);
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const headDeg = () => (2 * Math.atan2(head.quaternion.x, head.quaternion.w) * 180) / Math.PI;
  return { head, mixer, headDeg };
}

describe("createFrameLoop", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => setTimeout(cb, FRAME_MS));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("steps rig, hooks, motion, root yaw, bone offsets, participants, vrm.update, render, then puts the bones back", () => {
    const h = setup();
    h.hooks.add(() => h.order.push("hook"));
    h.offsetHooks.add(() => h.order.push("offsetHook"));
    h.loop.start();
    expect(h.order).toEqual([
      "rig",
      "hook",
      "motion",
      "faceBlink",
      "rootYaw",
      "offsetHook",
      "participant",
      "vrm.update",
      "render",
      "restore",
      "faceBlink.restore",
    ]);
    h.loop.dispose();
  });

  it("keeps the frame going when face-blink throws", () => {
    const h = setup();
    h.faceBlink.step = () => {
      throw new Error("boom");
    };
    let thrown: unknown;
    try {
      h.loop.start();
    } catch (err) {
      thrown = err;
    }
    h.loop.dispose();
    expect(thrown).toBeUndefined();
    expect(h.log.error).toHaveBeenCalledWith("face_blink_error", { error: "Error: boom" });
    expect(h.order).toContain("motion");
    expect(h.order).toContain("vrm.update");
    expect(h.order.slice(-3)).toEqual(["render", "restore", "faceBlink.restore"]);
  });

  it("a held clip keeps its rotation under two offsets every frame, and the bone holds the clip's rotation between frames", () => {
    stubVisibleDocument();
    const { head, mixer, headDeg } = holdHead(0, 21);
    const boneOffsets = createBoneOffsets();
    const offsetHooks = new Set<BoneOffsetFn>([(_ctx, add) => add(head, xDeg(1))]);
    let time = 0;
    const seenByUpdate: number[] = [];
    const seenBeforeMixer: number[] = [];
    const vrm = {
      update: () => {
        if (time >= 0.5) seenByUpdate.push(Math.round(headDeg() * 100) / 100);
      },
    } as unknown as VRM;
    const loop = createFrameLoop({
      participants: [{ step: () => boneOffsets.add(head, xDeg(2)), isConverging: () => false }],
      faceBlink: { step: () => {}, restore: () => {} },
      motion: {
        isConverging: () => true,
        step: (ctx) => {
          if (time >= 0.5) seenBeforeMixer.push(Math.round(headDeg() * 100) / 100);
          time += ctx.dt;
          mixer.update(ctx.dt);
        },
      },
      rig: { isConverging: () => false, step: () => {} },
      rootYaw: { isConverging: () => false, step: () => {} },
      tickHooks: new Set(),
      offsetHooks,
      boneOffsets,
      getVrm: () => vrm,
      render: () => {},
      log: { error: vi.fn(), info: vi.fn() } as unknown as Logger,
    });
    loop.start();
    vi.advanceTimersByTime(1500);
    loop.dispose();

    expect(seenByUpdate.length).toBeGreaterThan(40);
    expect([...new Set(seenByUpdate)]).toEqual([24]);
    expect([...new Set(seenBeforeMixer)]).toEqual([21]);
  });

  it("a throwing layer still leaves the bone on the motion's rotation", () => {
    stubVisibleDocument();
    const { head, mixer, headDeg } = holdHead(21, 21);
    const boneOffsets = createBoneOffsets();
    let throwing = true;
    const seenByUpdate: number[] = [];
    const vrm = {
      update: () => seenByUpdate.push(Math.round(headDeg() * 100) / 100),
    } as unknown as VRM;
    const loop = createFrameLoop({
      participants: [
        {
          step: () => {
            boneOffsets.add(head, xDeg(2));
            if (throwing) throw new Error("boom");
          },
          isConverging: () => false,
        },
      ],
      faceBlink: { step: () => {}, restore: () => {} },
      motion: { isConverging: () => true, step: (ctx) => mixer.update(ctx.dt) },
      rig: { isConverging: () => false, step: () => {} },
      rootYaw: { isConverging: () => false, step: () => {} },
      tickHooks: new Set(),
      offsetHooks: new Set(),
      boneOffsets,
      getVrm: () => vrm,
      render: () => {},
      log: { error: vi.fn(), info: vi.fn() } as unknown as Logger,
    });
    expect(() => loop.start()).toThrow("boom");
    expect(headDeg()).toBeCloseTo(21, 2);

    throwing = false;
    vi.advanceTimersByTime(100);
    loop.dispose();

    expect(seenByUpdate.length).toBeGreaterThan(3);
    expect([...new Set(seenByUpdate)]).toEqual([23]);
  });

  it("keeps the frame going when a tick hook throws", () => {
    const h = setup();
    h.hooks.add(() => {
      throw new Error("boom");
    });
    h.loop.start();
    expect(h.log.error).toHaveBeenCalledWith("tick_hook_error", { error: "Error: boom" });
    expect(h.order).toContain("vrm.update");
    expect(h.order.slice(-3)).toEqual(["render", "restore", "faceBlink.restore"]);
    h.loop.dispose();
  });

  it("pauses while hidden and resumes without a time jump", () => {
    const h = setup();
    h.setConverging(true);
    h.loop.start();
    vi.advanceTimersByTime(FRAME_MS);
    h.setVisibility("hidden");
    h.order.length = 0;
    vi.advanceTimersByTime(60_000);
    expect(h.order).toEqual([]);

    h.setVisibility("visible");
    expect(h.order).toContain("render");
    vi.advanceTimersByTime(FRAME_MS);
    for (const dt of h.dts.slice(-2)) expect(dt).toBeLessThan(0.1);
    h.loop.dispose();
  });

  it("draws no frame while suspended and draws again on resume", () => {
    const h = setup();
    h.setConverging(true);
    h.loop.start();
    vi.advanceTimersByTime(FRAME_MS);
    h.loop.suspend();
    h.order.length = 0;

    vi.advanceTimersByTime(1000);
    expect(h.order).toEqual([]);

    h.loop.resume();
    expect(h.order).toContain("render");
    vi.advanceTimersByTime(FRAME_MS);
    expect(h.order).toContain("render");
    h.loop.dispose();
  });

  it("drawCut draws the cut pose with its springs at rest while suspended and skips tick hooks", () => {
    stubVisibleDocument();
    const xAxis = new THREE.Vector3(1, 0, 0);
    const turned = new THREE.Quaternion().setFromAxisAngle(xAxis, Math.PI / 2);
    const springChain = (parentQuaternion?: THREE.Quaternion) => {
      const root = new THREE.Object3D();
      const parent = new THREE.Object3D();
      const bone = new THREE.Object3D();
      const tail = new THREE.Object3D();
      tail.position.set(0, -0.1, 0);
      root.add(parent);
      parent.add(bone);
      bone.add(tail);
      if (parentQuaternion) parent.quaternion.copy(parentQuaternion);
      const manager = new VRMSpringBoneManager();
      manager.addJoint(new VRMSpringBoneJoint(bone, tail, { stiffness: 1, gravityPower: 0 }));
      root.updateMatrixWorld(true);
      manager.setInitState();
      return { parent, bone, manager, rest: bone.quaternion.clone() };
    };
    const angleDeg = (a: THREE.Quaternion, b: THREE.Quaternion): number =>
      THREE.MathUtils.radToDeg(a.angleTo(b));
    const chain = springChain();
    const dts: number[] = [];
    const vrm = {
      update: (dt: number) => {
        dts.push(dt);
        chain.manager.update(dt);
      },
      springBoneManager: chain.manager,
    } as unknown as VRM;
    let renders = 0;
    const atRender: THREE.Quaternion[] = [];
    let tickCalls = 0;
    let offsetCalls = 0;
    const loop = createFrameLoop({
      participants: [],
      faceBlink: { step: () => {}, restore: () => {} },
      motion: { isConverging: () => true, step: () => {} },
      rig: { isConverging: () => false, step: () => {} },
      rootYaw: { isConverging: () => false, step: () => {} },
      tickHooks: new Set<TickFn>([
        () => {
          tickCalls += 1;
        },
      ]),
      offsetHooks: new Set<BoneOffsetFn>([
        () => {
          offsetCalls += 1;
        },
      ]),
      boneOffsets: { add: () => {}, restore: () => {} },
      getVrm: () => vrm,
      render: () => {
        renders += 1;
        atRender.push(chain.bone.quaternion.clone());
      },
      log: { error: vi.fn(), info: vi.fn() } as unknown as Logger,
    });
    loop.start();
    chain.parent.quaternion.copy(turned);
    vi.advanceTimersByTime(FRAME_MS);
    expect(angleDeg(chain.bone.quaternion, chain.rest)).toBeGreaterThan(10);

    loop.suspend();
    const rendersBefore = renders;
    const ticksBefore = tickCalls;
    const offsetsBefore = offsetCalls;
    loop.drawCut();

    expect(renders).toBe(rendersBefore + 1);
    expect(atRender.at(-1)).toBeDefined();
    const atRest = atRender.at(-1) as THREE.Quaternion;
    expect(angleDeg(atRest, chain.rest)).toBeCloseTo(0, 3);
    expect(tickCalls).toBe(ticksBefore);
    expect(offsetCalls).toBe(offsetsBefore + 1);

    loop.resume();
    vi.advanceTimersByTime(FRAME_MS);
    const moved = angleDeg(atRest, chain.bone.quaternion);
    const fresh = springChain(turned);
    fresh.manager.update(dts.at(-1) as number);
    expect(moved).toBeLessThanOrEqual(angleDeg(fresh.rest, fresh.bone.quaternion) + 1e-6);
    loop.dispose();
  });

  it("resume() while the document is hidden draws nothing until it is visible", () => {
    const h = setup();
    h.setConverging(true);
    h.loop.start();
    vi.advanceTimersByTime(FRAME_MS);
    h.loop.suspend();
    h.order.length = 0;
    vi.advanceTimersByTime(100);
    expect(h.order).toEqual([]);

    h.setVisibility("hidden");
    h.loop.resume();
    vi.advanceTimersByTime(1000);
    expect(h.order).toEqual([]);

    h.setVisibility("visible");
    vi.advanceTimersByTime(FRAME_MS);
    expect(h.order).toContain("render");
    h.loop.dispose();
  });

  it("resume() after dispose() does not restart the loop", () => {
    const h = setup();
    h.setConverging(true);
    h.loop.start();
    vi.advanceTimersByTime(FRAME_MS);
    h.loop.suspend();
    h.loop.dispose();
    h.order.length = 0;

    h.loop.resume();
    vi.advanceTimersByTime(1000);

    expect(h.order).toEqual([]);
  });

  it("a visibility change while suspended draws nothing", () => {
    const h = setup();
    h.setConverging(true);
    h.loop.start();
    vi.advanceTimersByTime(FRAME_MS);
    h.loop.suspend();
    h.order.length = 0;

    h.setVisibility("hidden");
    h.setVisibility("visible");
    vi.advanceTimersByTime(1000);

    expect(h.order).toEqual([]);
    h.loop.dispose();
  });

  it("skips idle frames past the 30fps cap and renders every frame when disabled", () => {
    const h = setup();
    h.loop.start();
    vi.advanceTimersByTime(FRAME_MS * 6);
    const throttled = h.order.filter((e) => e === "render").length;
    expect(throttled).toBeLessThan(5);

    h.loop.setIdleThrottleEnabled(false);
    h.order.length = 0;
    vi.advanceTimersByTime(FRAME_MS * 6);
    expect(h.order.filter((e) => e === "render").length).toBeGreaterThanOrEqual(5);
    h.loop.dispose();
  });
});
