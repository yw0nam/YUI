/** Per-frame right-arm IK application and tap-contact ripple detection. */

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
import { crossedFrame } from "./easing";
import type { ToolPanelArtKit, ToolPanelHandle } from "./panel-art";
import { TAP_CONTACT_FRAMES, TAP_FRAMES, type ToolClipId } from "./presentation";

export interface ArmDriver {
  resetTapTracker(): void;
  step(opts: {
    vrm: VRM;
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

/** Applies arm IK bone offsets during tool clips and fires ripples on tap contact frames. */
export function createArmDriver(): ArmDriver {
  let prevTapFrame = -1;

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
    resetTapTracker() {
      prevTapFrame = -1;
    },

    step(opts) {
      const {
        vrm,
        chain,
        reducedMotion,
        activeClip,
        clipMatchesCurrent,
        clipFrame,
        heldPanel,
        artKit,
        addRotation,
      } = opts;

      if (chain && !reducedMotion && activeClip && clipMatchesCurrent) {
        const ikWeight = armIkWeight(activeClip, clipFrame);
        const projWeight = heldPanel ? planeProjectionWeight(activeClip, clipFrame) : 0;
        applyCorrection(vrm, chain, heldPanel, ikWeight, projWeight, addRotation);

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
      }

      prevTapFrame = -1;
    },
  };
}
