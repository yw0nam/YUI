/** Reaction marks — single camera-facing canvas mesh beside her head or cheek for speech, touch, and Puzzled marks. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { ReactionMarkId } from "../../contract";
import { surfaceEase } from "../tool-panels/easing";
import { PANEL_RENDER_ORDER } from "../tool-panels/panel-art";
import { type Hand, type MarkSide, TOOL_PANELS_LAYER } from "../tool-panels/presentation";
import type { ThemeSource } from "../tool-panels/theme";
import type { VrmParticipant } from "../vrm-participant";
import { CANVAS_SIZE, lighterAccent, MARK_METRICS, paintReactionMark } from "./mark-art";

export type MarkKind = "question" | "bulb";
export type MarkSource = "cue" | "tool_panels";

export interface ToolPanelMarksPort {
  show(kind: MarkKind, side: MarkSide, hand: Hand): void;
  hide(): void;
}

export interface ReactionMarks {
  onVrmLoaded(vrm: VRM): void;
  onVrmDisposed(): void;
  /** Shows one mark on a side relative to her hand; cue marks replace any active mark and auto-exit after hold. */
  show(kind: ReactionMarkId, side?: MarkSide, source?: MarkSource, handOverride?: Hand): void;
  /** Shows a speech or touch Reaction mark beside her head or cheek, replacing any active mark. */
  showCue(kind: ReactionMarkId): void;
  /** Hides the active mark when owned by `source` (or unconditionally when omitted). */
  hide(source?: MarkSource): void;
  /** Enables or disables all Reaction marks (speech, touch, and Puzzled). */
  setEnabled(enabled: boolean): void;
  /** Preferred free hand side for speech and touch cue marks. */
  setHand(hand: Hand): void;
  /** Sole OS reduced-motion feed for Reaction marks. */
  setReducedMotion(reduced: boolean): void;
  step(dt: number, camera: THREE.PerspectiveCamera): void;
  /** True while a mark fades in or out, holds before auto-exit, swaps, or draws bulb rays. */
  isAnimating(): boolean;
  isConverging(): boolean;
  /** Source-bound port for tool panels so Puzzled uses its latched hand and never overrides cue marks. */
  forToolPanels(): ToolPanelMarksPort;
  /** VrmParticipant view driven by the renderer frame loop. */
  participant(camera: THREE.PerspectiveCamera): VrmParticipant;
  dispose(): void;
}

export const ENTER_DUR_S = 0.2;
export const SPEECH_MARK_HOLD_S = 1.2;
export const EXIT_DUR_S = 0.16;
export const RAYS_DRAW_DUR_S = 0.24;

/** Smallest rendered glyph height at the mount's size. */
const MIN_GLYPH_PX = 21;
/** Gap between the head silhouette and the mark's nearest drawn edge. */
const HEAD_CLEARANCE_PX = 14;
/** Keep the mark's outer edge inside the mount. */
const WINDOW_MARGIN_PX = 12;
/** Lowest the mark's centre may sit from the top of the mount. */
const MARK_TOP_MIN_PX = 54;
/** Smallest head height the vertical anchor trusts. */
const HEAD_MIN_HEIGHT_PX = 40;
/** Anchor ratios along the rest head silhouette height. */
const HEAD_ANCHOR_Y_RATIO = 0.24;
const CHEEK_ANCHOR_Y_RATIO = 0.66;
/** Above the tool panels' render order, so a mark draws over them. */
const MARK_RENDER_ORDER = PANEL_RENDER_ORDER + 1;

const DEFAULT_HEAD_HEIGHT_M = 0.22;
const HEAD_VERTEX_SAMPLES = 800;
const HEAD_MAX_X_M = 0.34;
const HEAD_BOTTOM_M = 0.02;

interface RestBounds {
  minY: number;
  maxY: number;
}

interface RestHeadSilhouette {
  leftHalfM: number;
  rightHalfM: number;
  topM: number;
  bottomM: number;
}

function defaultHeadSilhouette(headHeight: number): RestHeadSilhouette {
  const halfWidth = headHeight * 0.55;
  return { leftHalfM: halfWidth, rightHalfM: halfWidth, topM: headHeight, bottomM: 0 };
}

function readVertex(mesh: THREE.Mesh, index: number, out: THREE.Vector3): boolean {
  if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
    (mesh as THREE.SkinnedMesh).getVertexPosition(index, out);
    out.applyMatrix4(mesh.matrixWorld);
    return true;
  }
  const position = mesh.geometry.getAttribute("position");
  if (!position) return false;
  out.fromBufferAttribute(position, index).applyMatrix4(mesh.matrixWorld);
  return true;
}

/** Samples every mesh once at rest for the model height and, with a head bone, the head silhouette. */
function measureRest(
  vrm: VRM,
  headPos: THREE.Vector3 | null,
): { model: RestBounds | null; head: RestHeadSilhouette | null } {
  let modelMinY = Number.POSITIVE_INFINITY;
  let modelMaxY = Number.NEGATIVE_INFINITY;
  let headMinX = Number.POSITIVE_INFINITY;
  let headMaxX = Number.NEGATIVE_INFINITY;
  let headMinY = Number.POSITIVE_INFINITY;
  let headMaxY = Number.NEGATIVE_INFINITY;
  const point = new THREE.Vector3();

  vrm.scene.updateMatrixWorld(true);
  vrm.scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const count = mesh.geometry.getAttribute("position")?.count ?? 0;
    if (count === 0) return;
    const stride = Math.max(1, Math.floor(count / HEAD_VERTEX_SAMPLES));

    for (let index = 0; index < count; index += stride) {
      if (!readVertex(mesh, index, point)) continue;
      modelMinY = Math.min(modelMinY, point.y);
      modelMaxY = Math.max(modelMaxY, point.y);
      if (!headPos) continue;
      if (point.y < headPos.y - HEAD_BOTTOM_M) continue;
      if (Math.abs(point.x) > HEAD_MAX_X_M) continue;
      headMinX = Math.min(headMinX, point.x);
      headMaxX = Math.max(headMaxX, point.x);
      headMinY = Math.min(headMinY, point.y);
      headMaxY = Math.max(headMaxY, point.y);
    }
  });

  return {
    model: Number.isFinite(modelMinY) ? { minY: modelMinY, maxY: modelMaxY } : null,
    head:
      headPos && Number.isFinite(headMinX)
        ? {
            leftHalfM: headPos.x - headMinX,
            rightHalfM: headMaxX - headPos.x,
            topM: headMaxY - headPos.y,
            bottomM: headPos.y - headMinY,
          }
        : null,
  };
}

/** Returns a canvas's 2D context, throwing when the platform has none. */
function canvas2dContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2d context unavailable for reaction marks");
  return ctx;
}

/** Creates one canvas-painted, camera-facing Reaction mark mesh on TOOL_PANELS_LAYER. */
export function createReactionMarks(deps: {
  scene: THREE.Scene;
  theme: ThemeSource;
  mountWidth(): number;
  mountHeight(): number;
}): ReactionMarks {
  const { scene, theme, mountWidth, mountHeight } = deps;
  let palette = theme.readPalette();
  let accentTop = lighterAccent(theme, palette.accent);
  let isHearth =
    typeof document !== "undefined" && document.documentElement?.dataset.theme === "hearth";
  let cueHand: Hand = "right";
  let reducedMotion = false;
  let enabled = true;

  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_SIZE;
  canvas.height = CANVAS_SIZE;
  const ctx = canvas2dContext(canvas);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.layers.set(TOOL_PANELS_LAYER);
  mesh.renderOrder = MARK_RENDER_ORDER;
  mesh.visible = false;
  mesh.frustumCulled = false;
  scene.add(mesh);

  interface MarkSlot {
    kind: ReactionMarkId;
    side: MarkSide;
    source: MarkSource;
    hand?: Hand;
  }

  let active: MarkSlot = { kind: "question", side: "free", source: "tool_panels" };
  let wanted = false;
  let fadeProgress = 0;
  let fadeTarget: 0 | 1 = 0;
  let holdElapsedS = 0;
  let pendingSwap: MarkSlot | null = null;
  let rayElapsed = RAYS_DRAW_DUR_S;
  let rayProgress = 1;

  let headBone: THREE.Object3D | null = null;
  const restHeadPos = new THREE.Vector3(0, 1.4, 0);
  let headHeight = DEFAULT_HEAD_HEIGHT_M;
  let headSilhouette = defaultHeadSilhouette(DEFAULT_HEAD_HEIGHT_M);

  const liveHeadPos = new THREE.Vector3();
  const projected = new THREE.Vector3();

  function repaint(): void {
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    paintReactionMark(active.kind, { ctx, palette, theme, isHearth, accentTop, rayProgress });
    texture.needsUpdate = true;
  }

  function startRays(): void {
    rayElapsed = reducedMotion ? RAYS_DRAW_DUR_S : 0;
    rayProgress = reducedMotion ? 1 : 0;
  }

  /** Swaps in the queued mark once the old mark has faded out. */
  function applyPendingSwap(): void {
    if (!pendingSwap) return;
    active = pendingSwap;
    pendingSwap = null;
    holdElapsedS = 0;
    startRays();
    repaint();
    fadeTarget = 1;
  }

  function cueOwned(): boolean {
    return (
      pendingSwap?.source === "cue" || (active.source === "cue" && (wanted || fadeProgress > 0.01))
    );
  }

  const nearPoint = new THREE.Vector3();
  const farPoint = new THREE.Vector3();

  /** Converts a mount pixel to a world point at `worldZ`. */
  function unprojectAtZ(
    camera: THREE.PerspectiveCamera,
    px: number,
    py: number,
    worldZ: number,
    width: number,
    height: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    const ndcX = (px / width) * 2 - 1;
    const ndcY = 1 - (py / height) * 2;
    nearPoint.set(ndcX, ndcY, -1).unproject(camera);
    farPoint.set(ndcX, ndcY, 1).unproject(camera);
    const dz = farPoint.z - nearPoint.z;
    const t = Math.abs(dz) > 1e-6 ? (worldZ - nearPoint.z) / dz : 0;
    return out.copy(nearPoint).lerp(farPoint, t);
  }

  function resolveCenterX(
    silhouette: { minX: number; maxX: number },
    innerHalfPx: number,
    width: number,
    preferredRight: boolean,
  ): number {
    const clampRight = (x: number) => Math.min(x, width - WINDOW_MARGIN_PX - innerHalfPx);
    const clampLeft = (x: number) => Math.max(x, WINDOW_MARGIN_PX + innerHalfPx);

    const rightX = clampRight(silhouette.maxX + HEAD_CLEARANCE_PX + innerHalfPx);
    const leftX = clampLeft(silhouette.minX - HEAD_CLEARANCE_PX - innerHalfPx);
    const rightClearance = rightX - innerHalfPx - silhouette.maxX;
    const leftClearance = silhouette.minX - (leftX + innerHalfPx);

    if (preferredRight) {
      if (rightClearance < HEAD_CLEARANCE_PX && leftClearance > rightClearance) return leftX;
      return rightX;
    }
    if (leftClearance < HEAD_CLEARANCE_PX && rightClearance > leftClearance) return rightX;
    return leftX;
  }

  function place(camera: THREE.PerspectiveCamera, opacity: number): void {
    const width = Math.max(1, mountWidth());
    const height = Math.max(1, mountHeight());
    const metrics = MARK_METRICS[active.kind];

    if (headBone) headBone.getWorldPosition(liveHeadPos);
    else liveHeadPos.copy(restHeadPos);

    const markZ = liveHeadPos.z + 0.09;
    const distanceToCamera = Math.max(0.2, Math.abs(camera.position.z - markZ));
    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    const pxPerMeter = height / (2 * distanceToCamera * Math.tan(fovRad / 2));

    projected.copy(liveHeadPos).project(camera);
    const headPxX = (projected.x * 0.5 + 0.5) * width;
    const headPxY = (0.5 - projected.y * 0.5) * height;
    const silhouette = {
      minX: headPxX - headSilhouette.leftHalfM * pxPerMeter,
      maxX: headPxX + headSilhouette.rightHalfM * pxPerMeter,
      minY: headPxY - headSilhouette.topM * pxPerMeter,
      maxY: headPxY + headSilhouette.bottomM * pxPerMeter,
    };

    const minPlaneMeters = MIN_GLYPH_PX / metrics.glyphFrac / pxPerMeter;
    const basePlaneMeters = Math.max(headHeight * metrics.baseSizeMult, minPlaneMeters);
    const basePlanePx = basePlaneMeters * pxPerMeter;
    const innerHalfPx = basePlanePx * metrics.innerHalfFrac;
    const vertHalfPx = basePlanePx * metrics.vertHalfFrac;

    const effectiveHand = active.hand ?? cueHand;
    const preferredRight = (active.side === "free") === (effectiveHand === "right");
    const centerPxX = resolveCenterX(silhouette, innerHalfPx, width, preferredRight);

    const headHeightPx = Math.max(HEAD_MIN_HEIGHT_PX, silhouette.maxY - silhouette.minY);
    const yRatio = metrics.anchor === "cheek" ? CHEEK_ANCHOR_Y_RATIO : HEAD_ANCHOR_Y_RATIO;
    const maxY = height - WINDOW_MARGIN_PX - vertHalfPx;
    const minY = MARK_TOP_MIN_PX + vertHalfPx * 0.4;
    let centerPxY = Math.max(minY, Math.min(silhouette.minY + headHeightPx * yRatio, maxY));

    // Lift above the crown when neither side clears the head silhouette.
    const leftEdge = centerPxX - innerHalfPx;
    const rightEdge = centerPxX + innerHalfPx;
    if (leftEdge < silhouette.maxX && rightEdge > silhouette.minX) {
      centerPxY = Math.max(minY, silhouette.minY - HEAD_CLEARANCE_PX - vertHalfPx * 0.5);
    }

    const risePx = reducedMotion ? 0 : (1 - opacity) * 8;
    unprojectAtZ(camera, centerPxX, centerPxY + risePx, markZ, width, height, mesh.position);

    const scaleMult = reducedMotion ? 1 : metrics.scaleFrom + (1 - metrics.scaleFrom) * opacity;
    mesh.scale.set(basePlaneMeters * scaleMult, basePlaneMeters * scaleMult, 1);
    mesh.quaternion.copy(camera.quaternion);
    if (!reducedMotion && metrics.enterTiltRad !== 0) {
      mesh.rotateZ(metrics.enterTiltRad * (1 - opacity));
    }
    mesh.updateMatrixWorld(true);
  }

  const stopThemeWatch = theme.watch(() => {
    palette = theme.readPalette();
    accentTop = lighterAccent(theme, palette.accent);
    isHearth =
      typeof document !== "undefined" && document.documentElement?.dataset.theme === "hearth";
    repaint();
  });

  function clear(): void {
    wanted = false;
    fadeProgress = 0;
    fadeTarget = 0;
    holdElapsedS = 0;
    pendingSwap = null;
    rayElapsed = RAYS_DRAW_DUR_S;
    rayProgress = 1;
    material.opacity = 0;
    mesh.visible = false;
  }

  function show(
    nextKind: ReactionMarkId,
    nextSide: MarkSide = "free",
    source: MarkSource = "tool_panels",
    handOverride?: Hand,
  ): void {
    if (!enabled) return;
    if (source === "tool_panels" && cueOwned()) return;

    const nextSlot: MarkSlot = {
      kind: nextKind,
      side: nextSide,
      source,
      ...(handOverride !== undefined ? { hand: handOverride } : {}),
    };
    wanted = true;
    const sameActive =
      active.kind === nextSlot.kind &&
      active.side === nextSlot.side &&
      active.source === nextSlot.source &&
      active.hand === nextSlot.hand;

    if (sameActive) {
      pendingSwap = null;
      if (fadeProgress <= 0.01) {
        holdElapsedS = 0;
        startRays();
        repaint();
      } else if (source === "cue") {
        holdElapsedS = 0;
      }
      fadeTarget = 1;
      return;
    }

    if (fadeProgress <= 0.01) {
      active = nextSlot;
      pendingSwap = null;
      holdElapsedS = 0;
      startRays();
      repaint();
      fadeTarget = 1;
      return;
    }
    pendingSwap = nextSlot;
    fadeTarget = 0;
  }

  function hide(source?: MarkSource): void {
    if (source === "tool_panels" && cueOwned()) return;
    if (source === "tool_panels" && active.source !== "tool_panels" && pendingSwap === null) return;
    wanted = false;
    pendingSwap = null;
    fadeTarget = 0;
  }

  function stepWithCamera(dt: number, camera: THREE.PerspectiveCamera): void {
    if (fadeProgress !== fadeTarget) {
      const duration = fadeTarget === 1 ? ENTER_DUR_S : EXIT_DUR_S;
      const delta = dt / duration;
      fadeProgress =
        fadeTarget === 1 ? Math.min(1, fadeProgress + delta) : Math.max(0, fadeProgress - delta);
      if (fadeProgress === 0 && pendingSwap) applyPendingSwap();
    } else if (active.source === "cue" && wanted && fadeTarget === 1 && fadeProgress === 1) {
      holdElapsedS += dt;
      if (holdElapsedS >= SPEECH_MARK_HOLD_S) {
        wanted = false;
        fadeTarget = 0;
      }
    }

    if (active.kind === "bulb" && wanted && fadeTarget === 1 && rayProgress < 1) {
      rayElapsed = Math.min(RAYS_DRAW_DUR_S, rayElapsed + dt);
      const nextRay = reducedMotion ? 1 : surfaceEase(rayElapsed / RAYS_DRAW_DUR_S);
      if (nextRay !== rayProgress) {
        rayProgress = nextRay;
        repaint();
      }
    }

    const opacity = surfaceEase(fadeProgress);
    material.opacity = opacity;
    mesh.visible = opacity > 0.01;
    if (!mesh.visible) return;

    place(camera, opacity);
  }

  function isAnimating(): boolean {
    return (
      fadeProgress !== fadeTarget ||
      pendingSwap !== null ||
      (active.source === "cue" && wanted && fadeTarget === 1) ||
      (active.kind === "bulb" && wanted && rayProgress < 1)
    );
  }

  repaint();

  function onVrmLoaded(vrm: VRM): void {
    headBone = vrm.humanoid?.getNormalizedBoneNode("head") ?? null;
    vrm.scene.updateMatrixWorld(true);
    if (headBone) headBone.getWorldPosition(restHeadPos);

    const measured = measureRest(vrm, headBone ? restHeadPos : null);
    if (!headBone && measured.model) restHeadPos.set(0, measured.model.maxY - 0.24, 0);

    if (measured.model) {
      const bodyHeight = Math.max(0.9, measured.model.maxY - measured.model.minY);
      headHeight = THREE.MathUtils.clamp(
        measured.model.maxY - restHeadPos.y,
        bodyHeight * 0.135,
        bodyHeight * 0.195,
      );
    } else {
      headHeight = DEFAULT_HEAD_HEIGHT_M;
    }

    headSilhouette = measured.head ?? defaultHeadSilhouette(headHeight);
  }

  function onVrmDisposed(): void {
    headBone = null;
    clear();
  }

  return {
    onVrmLoaded,

    onVrmDisposed,

    show,

    showCue(kind) {
      show(kind, "free", "cue");
    },

    hide,

    setEnabled(nextEnabled) {
      if (enabled === nextEnabled) return;
      enabled = nextEnabled;
      if (!enabled) clear();
    },

    setHand(nextHand) {
      cueHand = nextHand;
    },

    setReducedMotion(reduced) {
      reducedMotion = reduced;
    },

    step: stepWithCamera,

    isAnimating,

    isConverging: isAnimating,

    forToolPanels() {
      return {
        show: (kind, side, hand) => show(kind, side, "tool_panels", hand),
        hide: () => hide("tool_panels"),
      };
    },

    participant(camera) {
      return {
        onVrmLoaded,
        onVrmDisposed,
        step: (ctx) => stepWithCamera(ctx.dt, camera),
        isConverging: isAnimating,
      };
    },

    dispose() {
      stopThemeWatch();
      scene.remove(mesh);
      mesh.geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
