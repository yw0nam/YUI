/** Tests for src/renderer/armchair/armrest-ik.ts: where the wrists land on skeletons of other arm lengths. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBoneOffsets } from "../motion/bone-offsets/bone-offsets";
import { createArmrestIk } from "./armrest-ik";

/** The chair's size on this skeleton: its hips rest at 0.9 of the authoring model's. */
const SCALE = 0.9;
/** AvatarSample_A's upper arm and forearm, about 0.22 m each. */
const AUTHORING_SEGMENT_M = 0.22;

type Side = "left" | "right";

function makeArms(armRatio: number) {
  const scene = new THREE.Group();
  const bones: Record<string, THREE.Object3D> = {};
  const length = AUTHORING_SEGMENT_M * armRatio;
  const add = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => {
    const bone = new THREE.Object3D();
    bone.position.set(x, y, z);
    parent.add(bone);
    bones[name] = bone;
    return bone;
  };
  for (const [side, sign] of [
    ["left", 1],
    ["right", -1],
  ] as const) {
    const upper = add(`${side}UpperArm`, scene, sign * 0.13, 0.78, -0.2);
    const lower = add(`${side}LowerArm`, upper, sign * length, 0, 0);
    add(`${side}Hand`, lower, sign * length, 0, 0);
  }
  const vrm = {
    scene,
    humanoid: { getNormalizedBoneNode: (name: string) => bones[name] ?? null },
  } as unknown as VRM;
  return { vrm, bones };
}

/** A skeleton in the armchair's rest, arms bent the way a clip would leave them: near the armrest, not on it. */
function seated(armRatio: number) {
  const { vrm, bones } = makeArms(armRatio);
  const offsets = createBoneOffsets();
  const ik = createArmrestIk(offsets.add);
  ik.onVrmLoaded(vrm, SCALE);
  for (const [side, sign] of [
    ["left", 1],
    ["right", -1],
  ] as const) {
    bones[`${side}UpperArm`]!.rotation.z = sign * -1.2;
    bones[`${side}LowerArm`]!.rotation.y = sign * -0.9;
    bones[`${side}Hand`]!.rotation.x = 0.3;
  }
  vrm.scene.updateMatrixWorld(true);

  const wrist = (side: Side) => bones[`${side}Hand`]!.getWorldPosition(new THREE.Vector3());
  const handTurn = (side: Side) => bones[`${side}Hand`]!.getWorldQuaternion(new THREE.Quaternion());
  const apply = (clipId: string, frame: number, lastFrame: number) => {
    offsets.restore();
    vrm.scene.updateMatrixWorld(true);
    ik.apply(vrm, clipId, frame / 30, lastFrame / 30);
    vrm.scene.updateMatrixWorld(true);
  };
  return { wrist, handTurn, apply };
}

/** Metres from the wrist to a contact point of the authoring model, at this skeleton's scale. */
const missM = (wrist: THREE.Vector3, [x, y, z]: readonly [number, number, number]) =>
  wrist.distanceTo(new THREE.Vector3(x, y, z).multiplyScalar(SCALE));

describe("createArmrestIk", () => {
  it.each([
    0.8, 1.25,
  ])("lands both wrists within 5 mm of the armrests, arms %s of the authoring arm", (ratio) => {
    const h = seated(ratio);
    const turns = [h.handTurn("left"), h.handTurn("right")];
    h.apply("chair_sit_down", 42, 90);
    const misses = [
      missM(h.wrist("left"), [0.2843, 0.58024, -0.18224]),
      missM(h.wrist("right"), [-0.2832, 0.5825, -0.1821]),
    ];
    expect(misses.map((m) => m < 0.005)).toEqual([true, true]);
    const turned = [h.handTurn("left"), h.handTurn("right")].map((q, i) => q.angleTo(turns[i]!));
    expect(turned.map((rad) => rad < 0.01)).toEqual([true, true]);
  });

  it.each([
    ["before the window", "chair_watch_in", 10, 60, false],
    ["at the first frame of a window inside the clip", "chair_sit_down", 30, 90, false],
    ["in a clip with no contact", "idle", 10, 60, false],
    ["at the last frame of a window the clip after continues", "chair_watch", 270, 270, true],
  ] as const)("moves the left arm only on a contact: %s", (_name, clip, frame, last, moved) => {
    const movedAt = (clipId: string, at: number, end: number) => {
      const h = seated(1);
      const before = h.wrist("left");
      h.apply(clipId, at, end);
      return h.wrist("left").distanceTo(before) > 0.001;
    };
    expect([movedAt(clip, frame, last), movedAt("chair_watch", 100, 270)]).toEqual([moved, true]);
  });

  it("carries a resting wrist to the next clip's point over 6 frames", () => {
    const h = seated(1);
    // Partway through the deep doze the wrist rests 1.6 cm from where the wake picks it up.
    h.apply("chair_doze_02", 159, 240);
    let before = h.wrist("left");
    const steps: number[] = [];
    for (let frame = 0; frame <= 6; frame++) {
      h.apply("chair_wake_02", frame, 46);
      steps.push(h.wrist("left").distanceTo(before));
      before = h.wrist("left");
    }

    expect(Math.max(...steps)).toBeLessThan(0.005);
    expect(missM(before, [0.2761, 0.585267, -0.140133])).toBeLessThan(0.002);
  });

  it("keeps a resting wrist on the armrest at frame 0 of the clip that carries on", () => {
    const h = seated(1);
    const before = h.wrist("left");
    h.apply("chair_watch_in", 60, 60);
    h.apply("chair_watch", 0, 270);
    expect(h.wrist("left").distanceTo(before)).toBeGreaterThan(0.05);
  });

  it("eases a hand that did not rest onto a contact that starts with its clip", () => {
    const h = seated(1);
    // The left hand has left the armrest by the end of the sit-down, and the stand-up starts on it.
    h.apply("chair_sit_down", 88, 90);
    const start = h.wrist("left");
    const moved = Array.from({ length: 7 }, (_, frame) => {
      h.apply("chair_stand_up", frame, 160);
      return h.wrist("left").distanceTo(start);
    });
    const full = moved[6]!;
    expect([moved[0]! < 0.001, moved[1]! < 0.2 * full, full > 0.05]).toEqual([true, true, true]);
  });

  it("eases the correction in over 6 frames", () => {
    const atFrame = (frame: number) => {
      const h = seated(1);
      const before = h.wrist("left");
      h.apply("chair_watch_in", frame, 60);
      return h.wrist("left").distanceTo(before);
    };
    const [half, full] = [atFrame(27), atFrame(30)];
    expect(half > 0.2 * full && half < 0.8 * full).toBe(true);
  });
});
