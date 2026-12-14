/** Per-frame dominant-hand IK application, cut-release fade-out ramp, and clip-contact ripple detection. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { BoneOffsets } from "../motion/bone-offsets/bone-offsets";
import {
  type ArmChain,
  armIkWeight,
  correctArmToTip,
  fingertipWorld,
  planeProjectionWeight,
} from "./arm-ik";
import { clamp01, crossedFrame, easeInOut } from "./easing";
import type { ToolPanelArtKit, ToolPanelHandle } from "./panel-art";
import {
  PUZZLED_FRAMES,
  PUZZLED_POKE_CONTACT_FRAMES,
  PUZZLED_TAP_CONTACT_FRAMES,
  SOLVED_FAST_CONTACT_FRAMES,
  SOLVED_FRAMES,
  SOLVED_SLOW_CONTACT_FRAMES,
  TAP_CONTACT_FRAMES,
  TAP_FRAMES,
  type ToolClipId,
} from "./presentation";

/** Minimum weight below which IK and plane-projection offsets are skipped as visually zero. */
const WEIGHT_EPSILON = 1e-4;

/** Contact frames per clip whose crossing fires one fingertip ripple, with that clip's loop length. */
const RIPPLE_CONTACTS: Partial<
  Record<ToolClipId, { readonly contacts: readonly number[]; readonly period: number }>
> = {
  tool_tap: { contacts: TAP_CONTACT_FRAMES, period: TAP_FRAMES },
  tool_puzzled: {
    contacts: [...PUZZLED_TAP_CONTACT_FRAMES, ...PUZZLED_POKE_CONTACT_FRAMES],
    period: PUZZLED_FRAMES,
  },
  tool_solved: {
    contacts: [...SOLVED_FAST_CONTACT_FRAMES, ...SOLVED_SLOW_CONTACT_FRAMES],
    period: SOLVED_FRAMES,
  },
};

interface CorrectionSnapshot {
  ikWeight: number;
  projWeight: number;
  hasPlane: boolean;
  readonly planePos: THREE.Vector3;
  readonly planeNormal: THREE.Vector3;
}

function createSnapshot(): CorrectionSnapshot {
  return {
    ikWeight: 0,
    projWeight: 0,
    hasPlane: false,
    planePos: new THREE.Vector3(),
    planeNormal: new THREE.Vector3(),
  };
}

export interface ArmDriver {
  startRelease(fadeMs: number): void;
  cancelRelease(): void;
  resetTapTracker(): void;
  reset(): void;
  isReleasing(): boolean;
  step(opts: {
    vrm: VRM;
    dt: number;
    chain: ArmChain | null;
    reducedMotion: boolean;
    activeClip: ToolClipId | null;
    clipMatchesCurrent: boolean;
    clipFrame: number;
    heldPanel: ToolPanelHandle | null;
    artKit: ToolPanelArtKit;
    addRotation: BoneOffsets["add"];
  }): void;
}

/** Applies arm IK bone offsets during tool clips and cut-release fades, firing a ripple at each clip contact. */
export function createArmDriver(): ArmDriver {
  let prevTapFrame = -1;
  let prevTapClip: ToolClipId | null = null;
  const last = createSnapshot();
  const release = createSnapshot();
  let releaseRemainingS = 0;
  let releaseDurationS = 0;

  const panelNormal = new THREE.Vector3();
  const clipTip = new THREE.Vector3();
  const projectedTip = new THREE.Vector3();
  const targetTip = new THREE.Vector3();
  const scratchOffset = new THREE.Vector3();

  function applyCorrection(
    vrm: VRM,
    chain: ArmChain,
    planePos: THREE.Vector3 | null,
    planeNorm: THREE.Vector3 | null,
    ikWeight: number,
    projWeight: number,
    addRotation: BoneOffsets["add"],
  ): void {
    if (ikWeight <= WEIGHT_EPSILON) return;
    vrm.scene.updateMatrixWorld(true);
    fingertipWorld(chain, clipTip);
    targetTip.copy(clipTip);
    if (planePos && planeNorm && projWeight > WEIGHT_EPSILON) {
      const signed = scratchOffset.copy(clipTip).sub(planePos).dot(planeNorm);
      projectedTip.copy(clipTip).addScaledVector(planeNorm, -signed);
      targetTip.lerp(projectedTip, projWeight);
    }
    const deltas = correctArmToTip(chain, targetTip, ikWeight);
    addRotation(chain.upper, deltas.upper);
    addRotation(chain.lower, deltas.lower);
    addRotation(chain.handBone, deltas.hand);
    chain.upper.updateWorldMatrix(false, true);
  }

  function recordLast(
    ikWeight: number,
    projWeight: number,
    planePos: THREE.Vector3 | null,
    planeNorm: THREE.Vector3 | null,
  ): void {
    last.ikWeight = ikWeight;
    last.projWeight = projWeight;
    if (planePos && planeNorm && projWeight > WEIGHT_EPSILON) {
      last.hasPlane = true;
      last.planePos.copy(planePos);
      last.planeNormal.copy(planeNorm);
    } else {
      last.hasPlane = false;
    }
  }

  return {
    startRelease(fadeMs) {
      if (fadeMs <= 0 || last.ikWeight <= WEIGHT_EPSILON) {
        releaseRemainingS = 0;
        return;
      }
      releaseDurationS = fadeMs / 1000;
      releaseRemainingS = releaseDurationS;
      release.ikWeight = last.ikWeight;
      release.projWeight = last.projWeight;
      release.hasPlane = last.hasPlane;
      if (last.hasPlane) {
        release.planePos.copy(last.planePos);
        release.planeNormal.copy(last.planeNormal);
      }
    },

    cancelRelease() {
      releaseRemainingS = 0;
    },

    resetTapTracker() {
      prevTapFrame = -1;
      prevTapClip = null;
    },

    reset() {
      prevTapFrame = -1;
      prevTapClip = null;
      last.ikWeight = 0;
      last.projWeight = 0;
      last.hasPlane = false;
      releaseRemainingS = 0;
    },

    isReleasing: () => releaseRemainingS > 0,

    step(opts) {
      const {
        vrm,
        dt,
        chain,
        reducedMotion,
        activeClip,
        clipMatchesCurrent,
        clipFrame,
        heldPanel,
        artKit,
        addRotation,
      } = opts;

      let releaseIk = 0;
      let releaseProj = 0;
      if (reducedMotion) {
        releaseRemainingS = 0;
      } else if (releaseRemainingS > 0) {
        releaseRemainingS = Math.max(0, releaseRemainingS - dt);
        const factor = easeInOut(clamp01(releaseRemainingS / releaseDurationS));
        releaseIk = release.ikWeight * factor;
        releaseProj = release.projWeight * factor;
      }

      if (chain && !reducedMotion && activeClip && clipMatchesCurrent) {
        const clipIk = armIkWeight(activeClip, clipFrame);
        const clipProj = heldPanel ? planeProjectionWeight(activeClip, clipFrame) : 0;
        const ikWeight = Math.max(clipIk, releaseIk);
        const projWeight = Math.max(clipProj, releaseProj);

        let planePos: THREE.Vector3 | null = null;
        let planeNorm: THREE.Vector3 | null = null;
        if (heldPanel && clipProj >= releaseProj && clipProj > WEIGHT_EPSILON) {
          planePos = heldPanel.group.position;
          planeNorm = panelNormal
            .set(0, 0, 1)
            .applyQuaternion(heldPanel.group.quaternion)
            .normalize();
        } else if (release.hasPlane && releaseProj > WEIGHT_EPSILON) {
          planePos = release.planePos;
          planeNorm = release.planeNormal;
        }

        applyCorrection(vrm, chain, planePos, planeNorm, ikWeight, projWeight, addRotation);
        recordLast(ikWeight, projWeight, planePos, planeNorm);

        const ripple = RIPPLE_CONTACTS[activeClip];
        if (ripple && heldPanel) {
          if (prevTapClip !== activeClip) {
            prevTapFrame = -1;
            prevTapClip = activeClip;
          }
          if (prevTapFrame >= 0) {
            for (const contactFrame of ripple.contacts) {
              if (crossedFrame(prevTapFrame, clipFrame, contactFrame, ripple.period)) {
                const tipWorld = fingertipWorld(chain, scratchOffset);
                const local = heldPanel.group.worldToLocal(tipWorld.clone());
                artKit.tap(heldPanel.kind, local.x, local.y);
              }
            }
          }
          prevTapFrame = clipFrame;
          return;
        }
        prevTapFrame = -1;
        prevTapClip = null;
        return;
      }

      prevTapFrame = -1;
      prevTapClip = null;
      if (chain && !reducedMotion && releaseIk > WEIGHT_EPSILON) {
        const planePos = release.hasPlane ? release.planePos : null;
        const planeNorm = release.hasPlane ? release.planeNormal : null;
        applyCorrection(vrm, chain, planePos, planeNorm, releaseIk, releaseProj, addRotation);
        recordLast(releaseIk, releaseProj, planePos, planeNorm);
        return;
      }

      recordLast(0, 0, null, null);
    },
  };
}
