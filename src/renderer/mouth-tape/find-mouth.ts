/** Her mouth in world space at rest, from the vertices the `aa` expression moves; null with none. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { MOUTH_EXPRESSION_KEY } from "../expression/mouth-lipsync";

/** Share of the largest displacement a vertex needs to count as moving with `aa`. */
const MOUTH_VERTEX_RATIO = 0.3;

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

/** Finds her mouth box in world space at rest from the vertices the `aa` expression moves. */
export function findMouth(
  vrm: VRM,
): { center: THREE.Vector3; frontZ: number; width: number } | null {
  const expression = vrm.expressionManager?.getExpression(MOUTH_EXPRESSION_KEY);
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

  const threshold = maxDisplacement * MOUTH_VERTEX_RATIO;
  const min = new THREE.Vector3(
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
  );
  const max = new THREE.Vector3(
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  );
  const point = new THREE.Vector3();
  for (const { mesh, distances } of targets) {
    for (const [i, distance] of distances.entries()) {
      if (distance < threshold) continue;
      mesh.getVertexPosition(i, point);
      point.applyMatrix4(mesh.matrixWorld);
      min.min(point);
      max.max(point);
    }
  }
  if (min.x > max.x) return null;

  return {
    center: new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2),
    frontZ: max.z,
    width: max.x - min.x,
  };
}
