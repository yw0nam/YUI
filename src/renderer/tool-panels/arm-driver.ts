/** Per-frame right-arm IK application, cut-release fade-out ramp, and tap-contact ripple detection. */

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
import { TAP_CONTACT_FRAMES, TAP_FRAMES, type ToolClipId } from "./presentation";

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

/** Applies arm IK bone offsets during tool clips and cut-release fades, firing ripples on tap contacts. */
export function createArmDriver(): ArmDriver {
  let prevTapFrame = -1;
  let lastIkWeight = 0;
  let lastProjWeight = 0;
  let hasLastPlane = false;
  const lastPlanePos = new THREE.Vector3();
  const lastPlaneNormal = new THREE.Vector3();

  let releaseRemainingS = 0;
  let releaseDurationS = 0;
  let releaseStartIk = 0;
  let releaseStartProj = 0;
  let releaseHasPlane = false;
  const releasePlanePos = new THREE.Vector3();
  const releasePlaneNormal = new THREE.Vector3();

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
    if (ikWeight <= 1e-4) return;
    vrm.scene.updateMatrixWorld(true);
    fingertipWorld(chain, clipTip);
    targetTip.copy(clipTip);
    if (planePos && planeNorm && projWeight > 1e-4) {
      const signed = scratchOffset.copy(clipTip).sub(planePos).dot(planeNorm);
      projectedTip.copy(clipTip).addScaledVector(planeNorm, -signed);
      targetTip.lerp(projectedTip, projWeight);
    }
    const deltas = correctArmToTip(chain, targetTip, ikWeight);
    addRotation(chain.upper, deltas.upper);
    addRotation(chain.lower, deltas.lower);
    addRotation(chain.hand, deltas.hand);
    chain.upper.updateWorldMatrix(false, true);
  }

  function clearRelease(): void {
    releaseRemainingS = 0;
    releaseDurationS = 0;
    releaseStartIk = 0;
    releaseStartProj = 0;
    releaseHasPlane = false;
  }

  function recordLast(
    ikWeight: number,
    projWeight: number,
    planePos: THREE.Vector3 | null,
    planeNorm: THREE.Vector3 | null,
  ): void {
    lastIkWeight = ikWeight;
    lastProjWeight = projWeight;
    if (planePos && planeNorm && projWeight > 1e-4) {
      hasLastPlane = true;
      lastPlanePos.copy(planePos);
      lastPlaneNormal.copy(planeNorm);
    } else {
      hasLastPlane = false;
    }
  }

  return {
    startRelease(fadeMs) {
      if (fadeMs <= 0 || lastIkWeight <= 1e-4) {
        clearRelease();
        return;
      }
      releaseDurationS = fadeMs / 1000;
      releaseRemainingS = releaseDurationS;
      releaseStartIk = lastIkWeight;
      releaseStartProj = lastProjWeight;
      releaseHasPlane = hasLastPlane;
      if (hasLastPlane) {
        releasePlanePos.copy(lastPlanePos);
        releasePlaneNormal.copy(lastPlaneNormal);
      }
    },

    cancelRelease: clearRelease,

    resetTapTracker() {
      prevTapFrame = -1;
    },

    reset() {
      prevTapFrame = -1;
      lastIkWeight = 0;
      lastProjWeight = 0;
      hasLastPlane = false;
      clearRelease();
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
        clearRelease();
      } else if (releaseRemainingS > 0) {
        releaseRemainingS = Math.max(0, releaseRemainingS - dt);
        const factor =
          releaseDurationS > 0 ? easeInOut(clamp01(releaseRemainingS / releaseDurationS)) : 0;
        releaseIk = releaseStartIk * factor;
        releaseProj = releaseStartProj * factor;
      }

      if (chain && !reducedMotion && activeClip && clipMatchesCurrent) {
        const clipIk = armIkWeight(activeClip, clipFrame);
        const clipProj = heldPanel ? planeProjectionWeight(activeClip, clipFrame) : 0;
        const ikWeight = Math.max(clipIk, releaseIk);
        const projWeight = Math.max(clipProj, releaseProj);

        let planePos: THREE.Vector3 | null = null;
        let planeNorm: THREE.Vector3 | null = null;
        if (heldPanel && clipProj >= releaseProj && clipProj > 1e-4) {
          planePos = heldPanel.group.position;
          planeNorm = panelNormal
            .set(0, 0, 1)
            .applyQuaternion(heldPanel.group.quaternion)
            .normalize();
        } else if (releaseHasPlane && releaseProj > 1e-4) {
          planePos = releasePlanePos;
          planeNorm = releasePlaneNormal;
        }

        applyCorrection(vrm, chain, planePos, planeNorm, ikWeight, projWeight, addRotation);
        recordLast(ikWeight, projWeight, planePos, planeNorm);

        if (activeClip === "tool_tap" && heldPanel) {
          if (prevTapFrame >= 0) {
            for (const contactFrame of TAP_CONTACT_FRAMES) {
              if (crossedFrame(prevTapFrame, clipFrame, contactFrame, TAP_FRAMES)) {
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
        return;
      }

      prevTapFrame = -1;
      if (chain && !reducedMotion && releaseIk > 1e-4) {
        const planePos = releaseHasPlane ? releasePlanePos : null;
        const planeNorm = releaseHasPlane ? releasePlaneNormal : null;
        applyCorrection(vrm, chain, planePos, planeNorm, releaseIk, releaseProj, addRotation);
        recordLast(releaseIk, releaseProj, planePos, planeNorm);
        return;
      }

      recordLast(0, 0, null, null);
    },
  };
}
