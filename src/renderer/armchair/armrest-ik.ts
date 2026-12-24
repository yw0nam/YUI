/** Arm IK that holds her wrists on the armrests while a chair clip rests them there. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { BoneOffsets } from "../motion/bone-offsets/bone-offsets";
import { type ArmChain, buildHandArmChain, correctArmToPoint } from "../motion/ik/arm-ik";
import { ARMREST_CONTACT_FPS, ARMREST_CONTACTS, type ContactWindow } from "./armrest-contacts";

/** Frames a correction takes to come in or leave at the end of a contact. */
const EASE_FRAMES = 6;
const SIDES = ["left", "right"] as const;

export interface ArmrestIk {
  /** Takes the arms of a VRM in rest pose; `scale` is the chair's size on it. */
  onVrmLoaded(vrm: VRM, scale: number): void;
  onVrmDisposed(): void;
  /** Corrects the arms for the frame `timeS` of a clip `durationS` long, `strength` (0..1) of the way. */
  apply(vrm: VRM, clipId: string, timeS: number, durationS: number, strength?: number): void;
}

/** How much of the contact holds at `frame`; a window on a clip's edge goes on into its neighbour, and `held` is the share the hand came with. */
function weightAt(window: ContactWindow, frame: number, lastFrame: number, held: number): number {
  const from = window[0]![0];
  const to = window[window.length - 1]![0];
  if (frame < from || frame > to) return 0;
  const eased = THREE.MathUtils.smoothstep(frame, from, from + EASE_FRAMES);
  const enter = from <= 0 ? Math.max(held, eased) : eased;
  const leave = to >= lastFrame ? 1 : 1 - THREE.MathUtils.smoothstep(frame, to - EASE_FRAMES, to);
  return enter * leave;
}

function pointAt(window: ContactWindow, frame: number, out: THREE.Vector3): THREE.Vector3 {
  const next = window.findIndex((key) => key[0] >= frame);
  const [f1, x1, y1, z1] = window[next]!;
  const [f0, x0, y0, z0] = window[Math.max(0, next - 1)]!;
  const t = f1 > f0 ? (frame - f0) / (f1 - f0) : 1;
  const { lerp } = THREE.MathUtils;
  return out.set(lerp(x0, x1, t), lerp(y0, y1, t), lerp(z0, z1, t));
}

export function createArmrestIk(addRotation: BoneOffsets["add"]): ArmrestIk {
  const chains: Partial<Record<(typeof SIDES)[number], ArmChain | null>> = {};
  let size = 1;
  /** Where each resting wrist was last put (authoring metres), and the move on from there after a clip change. */
  const rested: Partial<
    Record<
      (typeof SIDES)[number],
      {
        clip: string;
        frame: number;
        /** The share of the correction that was on as the clip began, and the share on now. */
        held: number;
        share: number;
        point: THREE.Vector3;
        from: THREE.Vector3 | null;
        since: number;
      }
    >
  > = {};
  const target = new THREE.Vector3();
  const wrist = new THREE.Vector3();
  const handWorld = new THREE.Quaternion();
  const handDelta = new THREE.Quaternion();

  /** Corrects `chain`'s arm `weight` of the way to its wrist at `point` (authoring metres). */
  function place(chain: ArmChain, point: THREE.Vector3, weight: number): void {
    const hand = chain.handBone;
    hand.getWorldQuaternion(handWorld);
    hand.getWorldPosition(wrist);
    const deltas = correctArmToPoint(chain, wrist, target.copy(point).multiplyScalar(size), weight);
    addRotation(chain.upper, deltas.upper);
    addRotation(chain.lower, deltas.lower);
    chain.upper.updateWorldMatrix(false, true);
    // The hand keeps the world rotation the clip gave it.
    hand.parent!.getWorldQuaternion(handDelta).multiply(hand.quaternion).invert();
    addRotation(hand, handDelta.multiply(handWorld));
  }

  return {
    onVrmLoaded(vrm, scale) {
      size = scale;
      for (const side of SIDES) delete rested[side];
      for (const side of SIDES) chains[side] = buildHandArmChain(vrm, side);
    },

    onVrmDisposed() {
      for (const side of SIDES) chains[side] = null;
    },

    apply(vrm, clipId, timeS, durationS, strength = 1) {
      const contacts = ARMREST_CONTACTS[clipId];
      const frame = timeS * ARMREST_CONTACT_FPS;
      const lastFrame = Math.round(durationS * ARMREST_CONTACT_FPS);
      vrm.scene.updateMatrixWorld(true);
      if (!contacts) {
        // A clip without contacts lets a resting wrist go over its opening frames.
        for (const side of SIDES) {
          const chain = chains[side];
          const last = rested[side];
          if (!chain || !last) continue;
          if (last.clip !== clipId) {
            last.clip = clipId;
            last.held = last.share;
          }
          last.share = last.held * (1 - THREE.MathUtils.smoothstep(frame, 0, EASE_FRAMES));
          if (last.share > 0) place(chain, last.point, strength * last.share);
          else delete rested[side];
        }
        return;
      }
      for (const side of SIDES) {
        const chain = chains[side];
        if (!chain) continue;
        const last = rested[side];
        delete rested[side];
        const changed = last !== undefined && last.clip !== clipId;
        // A loop that wraps back to its first frame comes resting too.
        const began = changed || (last !== undefined && frame < last.frame);
        const held = began ? last.share : (last?.held ?? 0);
        for (const window of contacts[side] ?? []) {
          const share = weightAt(window, frame, lastFrame, held);
          if (share <= 0) continue;
          pointAt(window, frame, target);
          let from = changed ? last.point : (last?.from ?? null);
          const since = changed ? frame : (last?.since ?? frame);
          // Over once the frames are up, or a loop wraps back past the change.
          if (frame < since || frame >= since + EASE_FRAMES) from = null;
          if (from) {
            const moved = THREE.MathUtils.smoothstep(frame, since, since + EASE_FRAMES);
            target.lerpVectors(from, target, moved);
          }
          const point = target.clone();
          rested[side] = { clip: clipId, frame, held, share, point, from, since };
          place(chain, point, strength * share);
        }
      }
    },
  };
}
