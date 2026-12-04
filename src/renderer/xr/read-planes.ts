/** Reads the detected planes out of an XR frame as world-space plane inputs. */
import * as THREE from "three";

/** The structural twin of `PlaneInput`, which `renderer` cannot import from `ambient`. */
export interface PlaneRead {
  orientation: "horizontal" | "vertical";
  label: string | null;
  y: number;
  polygon: { x: number; z: number }[];
}

const matrix = new THREE.Matrix4();
const point = new THREE.Vector3();

export function readPlanes(frame: XRFrame, refSpace: XRReferenceSpace): PlaneRead[] {
  const planes: PlaneRead[] = [];
  if (!frame.detectedPlanes) return planes;

  for (const plane of frame.detectedPlanes) {
    const pose = frame.getPose(plane.planeSpace, refSpace);
    if (!pose) continue;
    matrix.fromArray(pose.transform.matrix);
    planes.push({
      orientation: plane.orientation,
      label: plane.semanticLabel?.toLowerCase() ?? null,
      y: pose.transform.position.y,
      polygon: plane.polygon.map((p) => {
        point.set(p.x, p.y, p.z).applyMatrix4(matrix);
        return { x: point.x, z: point.z };
      }),
    });
  }
  return planes;
}
