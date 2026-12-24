/** Where the tool panels hang on the loaded model: her arms, the ring and held spots, and the point those are measured from. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { type ArmChain, buildHandArmChain } from "./arm-ik";
import type { Hand } from "./presentation";
import { computeArmRelativePlacement, type PanelPlacement } from "./ring-layout";

const DEFAULT_REST_HIPS_Y = 1.0;

interface HandAnchor {
  chain: ArmChain;
  standing: PanelPlacement;
  seated: PanelPlacement;
}

export interface PanelAnchor {
  /** Measures the model, which is still in its rest pose. */
  load(vrm: VRM): void;
  clear(): void;
  chain(hand: Hand): ArmChain | null;
  /** The ring and held spots for the posture she is in now. */
  placement(hand: Hand): PanelPlacement | null;
  /** Her root while she stands, her live hips while she sits; one vector, rewritten by each call. */
  origin(): THREE.Vector3;
}

export function createPanelAnchor(isSeated: () => boolean): PanelAnchor {
  let vrm: VRM | null = null;
  let restHipsY = DEFAULT_REST_HIPS_Y;
  const hands: Record<Hand, HandAnchor | null> = { right: null, left: null };
  const point = new THREE.Vector3();

  function measure(model: VRM, hand: Hand): HandAnchor | null {
    const chain = buildHandArmChain(model, hand);
    if (!chain) return null;
    return {
      chain,
      standing: computeArmRelativePlacement(chain, restHipsY),
      seated: computeArmRelativePlacement(chain, restHipsY, true),
    };
  }

  return {
    load(model) {
      vrm = model;
      restHipsY =
        model.humanoid?.getNormalizedBoneNode("hips")?.getWorldPosition(point).y ??
        DEFAULT_REST_HIPS_Y;
      hands.right = measure(model, "right");
      hands.left = measure(model, "left");
    },
    clear() {
      vrm = null;
      hands.right = null;
      hands.left = null;
    },
    chain: (hand) => hands[hand]?.chain ?? null,
    placement: (hand) => hands[hand]?.[isSeated() ? "seated" : "standing"] ?? null,
    origin() {
      if (!vrm) return point.set(0, 0, 0);
      const hips = isSeated() ? vrm.humanoid?.getNormalizedBoneNode("hips") : null;
      if (!hips) return point.copy(vrm.scene.position);
      // A loaded clip carries her hips over the root, so only their height differs from the rest pose.
      hips.getWorldPosition(point).y -= restHipsY;
      return point;
    },
  };
}
