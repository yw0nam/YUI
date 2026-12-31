/** Her mouth and the width her eyes span in world space at rest, from the vertices the `aa` and `blink` expressions move. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { MOUTH_EXPRESSION_KEY } from "../expression/mouth-lipsync";

/** Share of the largest displacement a vertex needs to count as moving with an expression. */
const MOVED_VERTEX_RATIO = 0.3;
/** The expression whose moved vertices mark her eyes. */
const EYES_EXPRESSION_KEY = "blink";

interface MorphTargetBind {
  primitives: THREE.Mesh[];
  index: number;
}

type MorphAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

function isMorphTargetBind(bind: unknown): bind is MorphTargetBind {
  if (typeof bind !== "object" || bind === null) return false;
  const candidate = bind as { primitives?: unknown; index?: unknown };
  return Array.isArray(candidate.primitives) && typeof candidate.index === "number";
}

/** The world-space box of the vertices an expression moves at rest; null when it moves none. */
function expressionBox(vrm: VRM, key: string): THREE.Box3 | null {
  const expression = vrm.expressionManager?.getExpression(key);
  if (!expression) return null;

  const targets: Array<{ mesh: THREE.Mesh; distances: number[] }> = [];
  let maxDisplacement = 0;
  for (const bind of expression.binds) {
    if (!isMorphTargetBind(bind)) continue;
    for (const mesh of bind.primitives) {
      const morph: MorphAttribute | undefined =
        mesh.geometry?.morphAttributes.position?.[bind.index];
      if (!morph) continue;
      const distances = new Array<number>(morph.count);
      for (let i = 0; i < morph.count; i++) {
        const distance = Math.hypot(morph.getX(i), morph.getY(i), morph.getZ(i));
        distances[i] = distance;
        if (distance > maxDisplacement) maxDisplacement = distance;
      }
      targets.push({ mesh, distances });
    }
  }
  if (!(maxDisplacement > 0)) return null;

  const threshold = maxDisplacement * MOVED_VERTEX_RATIO;
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (const { mesh, distances } of targets) {
    for (const [i, distance] of distances.entries()) {
      if (distance < threshold) continue;
      mesh.getVertexPosition(i, point);
      box.expandByPoint(point.applyMatrix4(mesh.matrixWorld));
    }
  }
  return box.isEmpty() ? null : box;
}

/** Finds her mouth box in world space at rest from the vertices the `aa` expression moves. */
export function findMouth(
  vrm: VRM,
): { center: THREE.Vector3; frontZ: number; width: number } | null {
  const box = expressionBox(vrm, MOUTH_EXPRESSION_KEY);
  if (!box) return null;
  return {
    center: box.getCenter(new THREE.Vector3()),
    frontZ: box.max.z,
    width: box.max.x - box.min.x,
  };
}

/** The width her eyes span, outer corner to outer corner, from the vertices `blink` moves; null with none. */
export function findEyeSpan(vrm: VRM): number | null {
  const box = expressionBox(vrm, EYES_EXPRESSION_KEY);
  return box ? box.max.x - box.min.x : null;
}
