/** Read-only screen probes of the loaded model: feet anchor, width, seat and tap points, hand anchors, pixels per metre. */
import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { Renderer } from "../../types";
import {
  characterScreenHeight,
  projectToScreen,
  seatAnchorWorld,
  worldYPerPixel,
} from "./perch-geometry";
import { projectBoxWidthPx, projectFeetAnchor } from "./project-anchor";

export interface ScreenProbeDeps {
  camera: THREE.PerspectiveCamera;
  getVrm: () => VRM | undefined;
  getModelBox: () => THREE.Box3 | undefined;
  mountWidth: () => number;
  mountHeight: () => number;
  hipsBone: () => THREE.Object3D | null;
  seatDrop: number;
  /** The camera fit to a window of `aspect` at stage framing `k`, null with nothing to fit. */
  cameraAt: (aspect: number, k: number) => THREE.PerspectiveCamera | null;
}

export type ScreenProbes = Pick<
  Renderer,
  | "getCharacterAnchor"
  | "getFrameFit"
  | "getFloorSeamShare"
  | "getCharacterWidthPx"
  | "getPerchProbe"
  | "getTapPoints"
  | "getHandAnchors"
  | "getPxPerMetre"
>;

export function createScreenProbes(deps: ScreenProbeDeps): ScreenProbes {
  const { camera, getVrm, getModelBox, mountWidth, mountHeight, hipsBone, seatDrop, cameraAt } =
    deps;
  const bodyBoxScratch = new THREE.Box3();
  const bodyOffsetScratch = new THREE.Vector3();
  const pxPerMetreScratch = new THREE.Vector3();
  const pxPerMetreForward = new THREE.Vector3();
  const bodyFeetScratch = new THREE.Vector3();
  const headScratch = new THREE.Vector3();
  const floorSeamScratch = new THREE.Vector3();

  /** Her rest-pose load box carried by the scene's x and z — the peek pin, not the perch pin. */
  function bodyBox(): THREE.Box3 | null {
    const currentVrm = getVrm();
    const box = getModelBox();
    if (!currentVrm || !box) return null;
    const { position } = currentVrm.scene;
    return bodyBoxScratch.copy(box).translate(bodyOffsetScratch.set(position.x, 0, position.z));
  }

  /** Her standing height in px: the head bone over the carried box's feet. */
  function characterHeight(head: THREE.Object3D, w: number, h: number): number | null {
    const box = bodyBox();
    if (!box) return null;
    bodyFeetScratch.set((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
    return characterScreenHeight(head.getWorldPosition(headScratch), bodyFeetScratch, camera, w, h);
  }

  /** Pixels per metre at her feet through `cam` on a canvas `canvasH` tall; null when not finite. */
  function pxPerMetre(
    cam: THREE.PerspectiveCamera,
    box: THREE.Box3,
    canvasH: number,
  ): number | null {
    cam.updateMatrixWorld();
    // Measured at the feet — the same point the floor gate and the stroll travel on.
    const { min, max } = box;
    const depth = pxPerMetreScratch
      .set((min.x + max.x) / 2, min.y, (min.z + max.z) / 2)
      .sub(cam.position)
      .dot(cam.getWorldDirection(pxPerMetreForward));
    const perPixel = worldYPerPixel(cam, depth, canvasH);
    return Number.isFinite(perPixel) && perPixel > 0 ? 1 / perPixel : null;
  }

  return {
    getFrameFit(width, height, k) {
      const modelBox = getModelBox();
      const at = modelBox && cameraAt(width / height, k);
      if (!modelBox || !at) return null;
      const feet = projectFeetAnchor(modelBox, at, 1, 1);
      const there = pxPerMetre(at, modelBox, height);
      const now = pxPerMetre(camera, modelBox, mountHeight());
      if (!feet || there === null || now === null) return null;
      return { feetShare: feet.y, scale: there / now };
    },
    // The seam is cut on the box's mid-plane, not the corner `getFrameFit` projects.
    getFloorSeamShare(width, height, k, worldY) {
      const modelBox = getModelBox();
      const at = modelBox && Number.isFinite(worldY) ? cameraAt(width / height, k) : null;
      if (!modelBox || !at) return null;
      const { min, max } = modelBox;
      floorSeamScratch.set((min.x + max.x) / 2, worldY, 0).project(at);
      const share = 1 - (floorSeamScratch.y * 0.5 + 0.5);
      return Number.isFinite(share) ? share : null;
    },
    getCharacterAnchor() {
      const box = bodyBox();
      if (!box) return null;
      camera.updateMatrixWorld();
      return projectFeetAnchor(box, camera, mountWidth(), mountHeight());
    },
    getCharacterWidthPx() {
      const box = bodyBox();
      if (!box) return null;
      camera.updateMatrixWorld();
      return projectBoxWidthPx(box, camera, mountWidth());
    },
    getPerchProbe() {
      const currentVrm = getVrm();
      if (!currentVrm) return null;
      const head = currentVrm.humanoid?.getNormalizedBoneNode("head");
      const hips = hipsBone();
      if (!head || !hips) return null;
      const w = mountWidth();
      const h = mountHeight();
      camera.updateMatrixWorld();

      // Seat: live hips (+seatDrop) → the pet window's client CSS px (mirrors getCharacterAnchor's project path).
      const hipsWorld = hips.getWorldPosition(new THREE.Vector3());
      const seat = seatAnchorWorld(hipsWorld, seatDrop);
      const seatPx = projectToScreen(seat, camera, w, h);
      if (!seatPx) return null;

      const charHpx = characterHeight(head, w, h);
      if (charHpx === null) return null;

      return { seatPx: { x: seatPx.x, y: seatPx.y }, charHpx };
    },
    getTapPoints() {
      const currentVrm = getVrm();
      if (!currentVrm) return null;
      const humanoid = currentVrm.humanoid;
      const head = humanoid?.getNormalizedBoneNode("head");
      if (!head) return null;
      const w = mountWidth();
      const h = mountHeight();
      camera.updateMatrixWorld();
      const charHpx = characterHeight(head, w, h);
      if (charHpx === null || !Number.isFinite(charHpx) || charHpx <= 0) return null;
      const project = (bone: THREE.Object3D | null | undefined) =>
        bone ? projectToScreen(bone.getWorldPosition(new THREE.Vector3()), camera, w, h) : null;
      const chest =
        humanoid?.getNormalizedBoneNode("upperChest") ?? humanoid?.getNormalizedBoneNode("chest");
      return {
        head: project(head),
        chest: project(chest),
        hips: project(hipsBone()),
        charHpx,
      };
    },
    getHandAnchors() {
      const currentVrm = getVrm();
      if (!currentVrm) return null;
      const humanoid = currentVrm.humanoid;
      const left = humanoid?.getNormalizedBoneNode("leftHand");
      const right = humanoid?.getNormalizedBoneNode("rightHand");
      if (!left || !right) return null;
      const w = mountWidth();
      const h = mountHeight();
      camera.updateMatrixWorld();
      const project = (bone: THREE.Object3D) =>
        projectToScreen(bone.getWorldPosition(new THREE.Vector3()), camera, w, h);
      const leftPx = project(left);
      const rightPx = project(right);
      if (!leftPx || !rightPx) return null;
      return {
        left: { x: leftPx.x, y: leftPx.y },
        right: { x: rightPx.x, y: rightPx.y },
      };
    },
    getPxPerMetre() {
      const box = bodyBox();
      if (!box) return null;
      return pxPerMetre(camera, box, mountHeight());
    },
  };
}
