/** Per-frame right-arm IK application, tap-release fade-out ramp, and tap-contact detection. */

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

const DEFAULT_TAP_RELEASE_S = 0.3;

export interface ArmDriver {
  startTapRelease(fadeMs: number): void;
  cancelRelease(): void;
  resetTapTracker(): void;
  isReleasing(): boolean;
  step(opts: {
    vrm: VRM;
    dt: number;
    chain: ArmChain | null;
    reducedMotion: boolean;
    exiting: boolean;
    activeClip: ToolClipId | null;
    clipMatchesCurrent: boolean;
    clipFrame: number;
    heldPanel: ToolPanelHandle | null;
    artKit: ToolPanelArtKit;
    addRotation: BoneOffsets["add"];
  }): boolean;
}

/** Applies arm IK bone offsets during tool clips and tap release, returning true on a tap contact frame. */
export function createArmDriver(): ArmDriver {
  let prevTapFrame = -1;
  let releaseRemainingS = 0;
  let releaseDurationS = DEFAULT_TAP_RELEASE_S;

  const panelNormal = new THREE.Vector3();
  const clipTip = new THREE.Vector3();
  const projectedTip = new THREE.Vector3();
  const targetTip = new THREE.Vector3();
  const scratchOffset = new THREE.Vector3();

  function applyCorrection(
    vrm: VRM,
    chain: ArmChain,
    heldPanel: ToolPanelHandle | null,
    ikWeight: number,
    projWeight: number,
    addRotation: BoneOffsets["add"],
  ): void {
    if (ikWeight <= 1e-4) return;
    vrm.scene.updateMatrixWorld(true);
    fingertipWorld(chain, clipTip);
    targetTip.copy(clipTip);
    if (heldPanel && projWeight > 1e-4) {
      panelNormal.set(0, 0, 1).applyQuaternion(heldPanel.group.quaternion).normalize();
      const signed = scratchOffset.copy(clipTip).sub(heldPanel.group.position).dot(panelNormal);
      projectedTip.copy(clipTip).addScaledVector(panelNormal, -signed);
      targetTip.lerp(projectedTip, projWeight);
    }
    const deltas = correctArmToTip(chain, targetTip, ikWeight);
    addRotation(chain.upper, deltas.upper);
    addRotation(chain.lower, deltas.lower);
    addRotation(chain.hand, deltas.hand);
    chain.upper.updateWorldMatrix(false, true);
  }

  return {
    startTapRelease(fadeMs) {
      if (fadeMs <= 0) {
        releaseRemainingS = 0;
        return;
      }
      releaseDurationS = fadeMs / 1000;
      releaseRemainingS = releaseDurationS;
    },

    cancelRelease() {
      releaseRemainingS = 0;
    },

    resetTapTracker() {
      prevTapFrame = -1;
    },

    isReleasing: () => releaseRemainingS > 0,

    step(opts) {
      const {
        vrm,
        dt,
        chain,
        reducedMotion,
        exiting,
        activeClip,
        clipMatchesCurrent,
        clipFrame,
        heldPanel,
        artKit,
        addRotation,
      } = opts;

      let releaseWeight = 0;
      if (reducedMotion || exiting) {
        releaseRemainingS = 0;
      } else if (releaseRemainingS > 0) {
        releaseRemainingS = Math.max(0, releaseRemainingS - dt);
        releaseWeight = easeInOut(clamp01(releaseRemainingS / releaseDurationS));
      }

      if (chain && !reducedMotion && activeClip && clipMatchesCurrent) {
        const ikWeight = Math.max(armIkWeight(activeClip, clipFrame), releaseWeight);
        const projWeight = heldPanel
          ? Math.max(planeProjectionWeight(activeClip, clipFrame), releaseWeight)
          : 0;
        applyCorrection(vrm, chain, heldPanel, ikWeight, projWeight, addRotation);

        if (activeClip === "tool_tap" && heldPanel) {
          let contacted = false;
          if (prevTapFrame >= 0) {
            for (const contactFrame of TAP_CONTACT_FRAMES) {
              if (crossedFrame(prevTapFrame, clipFrame, contactFrame, TAP_FRAMES)) {
                const tipWorld = fingertipWorld(chain, scratchOffset);
                const local = heldPanel.group.worldToLocal(tipWorld.clone());
                artKit.tap(heldPanel.kind, local.x, local.y);
                contacted = true;
              }
            }
          }
          prevTapFrame = clipFrame;
          return contacted;
        }
        prevTapFrame = -1;
        return false;
      }

      prevTapFrame = -1;
      if (chain && !reducedMotion && !exiting && heldPanel && releaseWeight > 0) {
        applyCorrection(vrm, chain, heldPanel, releaseWeight, releaseWeight, addRotation);
      }
      return false;
    },
  };
}
