/** Reaction marks — the question mark and the light bulb beside her head while tool panels show, drawn like the ring line on the tool panels' layer. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { clamp01, surfaceEase } from "./easing";
import type { ToolPanelPalette } from "./palette";
import { type Hand, TOOL_PANELS_LAYER } from "./presentation";
import type { ThemeSource } from "./theme";

/** The side of her head a mark takes, judged by her hands. */
type MarkSide = "free" | "held";

export type MarkKind = "question" | "bulb";

export interface ReactionMarks {
  onVrmLoaded(vrm: VRM): void;
  onVrmDisposed(): void;
  /** Shows one mark on a side relative to her hand; replaces the one showing. */
  show(kind: MarkKind, side: MarkSide): void;
  hide(): void;
  setHand(hand: Hand): void;
  setReducedMotion(reduced: boolean): void;
  step(dt: number, camera: THREE.PerspectiveCamera): void;
  /** True while a mark fades in or out or its rays draw. */
  isAnimating(): boolean;
  dispose(): void;
}

const CANVAS_SIZE = 512;
const STAGE_W = 400;
const STAGE_H = 600;
const ENTER_DUR_S = 0.2;
const EXIT_DUR_S = 0.16;
const RAYS_DRAW_DUR_S = 0.24;
const QUESTION_SCALE_FROM = 0.92;
const BULB_SCALE_FROM = 0.9;

/** Smallest rendered glyph height at 400x600. */
const MIN_GLYPH_PX = 21;
/** Gap between the head silhouette and the mark's nearest drawn edge. */
const HEAD_CLEARANCE_PX = 14;
/** Keep the mark's outer edge inside the stage. */
const WINDOW_MARGIN_PX = 12;
/** Above the tool panels' render order, so a mark draws over them. */
const MARK_RENDER_ORDER = 4;

const DEFAULT_HEAD_HEIGHT_M = 0.22;
const HEAD_SLICES = 14;
const HEAD_VERTEX_SAMPLES = 800;
const HEAD_MAX_X_M = 0.34;

interface MarkMetrics {
  baseSizeMult: number;
  glyphFrac: number;
  innerHalfFrac: number;
  outerHalfFrac: number;
  vertHalfFrac: number;
}

const QUESTION_METRICS: MarkMetrics = {
  baseSizeMult: 0.72,
  glyphFrac: 322 / 512,
  innerHalfFrac: 116 / 512,
  outerHalfFrac: 116 / 512,
  vertHalfFrac: 204 / 512,
};

const BULB_METRICS: MarkMetrics = {
  baseSizeMult: 0.82,
  glyphFrac: 318 / 512,
  innerHalfFrac: 176 / 512,
  outerHalfFrac: 176 / 512,
  vertHalfFrac: 218 / 512,
};

/** Smooth humanist "?" hook path centered on (cx, cy). */
function traceQuestionHook(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
): void {
  const px = (dx: number) => cx + dx * scale;
  const py = (dy: number) => cy + dy * scale;
  ctx.beginPath();
  ctx.moveTo(px(-64), py(-76));
  ctx.bezierCurveTo(px(-64), py(-148), px(68), py(-148), px(68), py(-72));
  ctx.bezierCurveTo(px(68), py(-18), px(12), py(-8), px(4), py(24));
  ctx.bezierCurveTo(px(0), py(38), px(0), py(48), px(0), py(60));
}

/** Paints the question mark as the ring line's under stroke and accent stroke. */
function paintQuestionMark(ctx: CanvasRenderingContext2D, palette: ToolPanelPalette): void {
  const cx = 256;
  const cy = 246;
  const scale = 1.06;
  const dotY = cy + 132 * scale;

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.strokeStyle = palette.ringUnderStroke;
  ctx.lineWidth = 78;
  traceQuestionHook(ctx, cx, cy, scale);
  ctx.stroke();
  ctx.fillStyle = palette.ringUnderStroke;
  ctx.beginPath();
  ctx.arc(cx, dotY, 42, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 42;
  traceQuestionHook(ctx, cx, cy, scale);
  ctx.stroke();
  ctx.fillStyle = palette.accent;
  ctx.beginPath();
  ctx.arc(cx, dotY, 23, 0, Math.PI * 2);
  ctx.fill();
}

/** Traces the light bulb's rounded globe and tapered neck. */
function traceBulbBody(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.beginPath();
  ctx.moveTo(cx - 42, cy + 72);
  ctx.bezierCurveTo(cx - 46, cy + 32, cx - 96, cy + 4, cx - 96, cy - 48);
  ctx.bezierCurveTo(cx - 96, cy - 112, cx - 50, cy - 150, cx, cy - 150);
  ctx.bezierCurveTo(cx + 50, cy - 150, cx + 96, cy - 112, cx + 96, cy - 48);
  ctx.bezierCurveTo(cx + 96, cy + 4, cx + 46, cy + 32, cx + 42, cy + 72);
  ctx.closePath();
}

/** Traces the screw base cap lines below the bulb neck. */
function traceBulbBase(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.beginPath();
  ctx.moveTo(cx - 36, cy + 112);
  ctx.lineTo(cx + 36, cy + 112);
  ctx.moveTo(cx - 20, cy + 144);
  ctx.lineTo(cx + 20, cy + 144);
}

/** Traces the three short rays around the bulb's upper crown, drawn outward by `progress`. */
function traceBulbRays(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  progress: number,
): void {
  const k = clamp01(progress);
  if (k <= 0.01) return;
  const domeCenterY = cy - 52;
  const innerRadius = 138;
  const outerRadius = 186;
  const endRadius = innerRadius + (outerRadius - innerRadius) * k;
  const angles = [-Math.PI / 2 - 0.78, -Math.PI / 2, -Math.PI / 2 + 0.78];
  ctx.beginPath();
  for (const angle of angles) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    ctx.moveTo(cx + cos * innerRadius, domeCenterY + sin * innerRadius);
    ctx.lineTo(cx + cos * endRadius, domeCenterY + sin * endRadius);
  }
}

/** Paints the light bulb with its rays at `rayProgress`, in the ring line's two strokes. */
function paintBulbMark(
  ctx: CanvasRenderingContext2D,
  palette: ToolPanelPalette,
  rayProgress: number,
): void {
  const cx = 256;
  const cy = 292;
  const underWidth = 58;
  const accentWidth = 28;

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const layers: Array<{ color: string; width: number }> = [
    { color: palette.ringUnderStroke, width: underWidth },
    { color: palette.accent, width: accentWidth },
  ];
  for (const layer of layers) {
    ctx.strokeStyle = layer.color;
    ctx.lineWidth = layer.width;
    traceBulbBody(ctx, cx, cy);
    ctx.stroke();
    traceBulbBase(ctx, cx, cy);
    ctx.stroke();
    ctx.lineWidth = layer.width * 0.84;
    traceBulbRays(ctx, cx, cy, rayProgress);
    ctx.stroke();
  }
}

interface Fade {
  from: number;
  target: number;
  elapsed: number;
  dur: number;
}

interface HeadSample {
  mesh: THREE.Mesh;
  skinned: boolean;
  index: number;
}

interface SilhouettePx {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface SilhouetteWorld {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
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

/** Samples the vertices of every mesh once to find the model's vertical extent. */
function measureModelBounds(vrm: VRM): { minY: number; maxY: number } | null {
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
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
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
  });

  return Number.isFinite(minY) ? { minY, maxY } : null;
}

/** Picks the head's outer vertices per vertical slice for the live silhouette. */
function buildHeadSamples(vrm: VRM, headY: number, crownY: number): HeadSample[] {
  const minY = headY - 0.02;
  const maxY = crownY + 0.05;
  const sliceHeight = Math.max(1e-4, (maxY - minY) / HEAD_SLICES);

  interface Candidate {
    mesh: THREE.Mesh;
    skinned: boolean;
    index: number;
    x: number;
    y: number;
  }

  const leftBest: Array<Candidate | null> = Array(HEAD_SLICES).fill(null);
  const rightBest: Array<Candidate | null> = Array(HEAD_SLICES).fill(null);
  const topBest: Array<Candidate | null> = Array(HEAD_SLICES).fill(null);
  const extras: Candidate[] = [];
  const point = new THREE.Vector3();

  vrm.scene.updateMatrixWorld(true);
  vrm.scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const count = mesh.geometry.getAttribute("position")?.count ?? 0;
    if (count === 0) return;
    const skinned = Boolean((mesh as THREE.SkinnedMesh).isSkinnedMesh);
    const stride = Math.max(1, Math.floor(count / HEAD_VERTEX_SAMPLES));

    for (let index = 0; index < count; index += stride) {
      if (!readVertex(mesh, index, point)) continue;
      if (point.y < minY || point.y > maxY) continue;
      if (Math.abs(point.x) > HEAD_MAX_X_M) continue;
      const slice = Math.min(
        HEAD_SLICES - 1,
        Math.max(0, Math.floor((point.y - minY) / sliceHeight)),
      );
      const candidate: Candidate = { mesh, skinned, index, x: point.x, y: point.y };
      const left = leftBest[slice];
      if (!left || point.x < left.x) leftBest[slice] = candidate;
      const right = rightBest[slice];
      if (!right || point.x > right.x) rightBest[slice] = candidate;
      const top = topBest[slice];
      if (!top || point.y > top.y) topBest[slice] = candidate;
      if (extras.length < 60 && index % (stride * 9) === 0) extras.push(candidate);
    }
  });

  const samples: HeadSample[] = [];
  const seen = new Set<string>();
  const push = (candidate: Candidate | null): void => {
    if (!candidate) return;
    const key = `${candidate.mesh.uuid}:${candidate.index}`;
    if (seen.has(key)) return;
    seen.add(key);
    samples.push({ mesh: candidate.mesh, skinned: candidate.skinned, index: candidate.index });
  };
  for (let slice = 0; slice < HEAD_SLICES; slice++) {
    push(leftBest[slice]);
    push(rightBest[slice]);
    push(topBest[slice]);
  }
  for (const extra of extras) push(extra);
  return samples;
}

function metricsFor(kind: MarkKind): MarkMetrics {
  return kind === "bulb" ? BULB_METRICS : QUESTION_METRICS;
}

/** Returns a canvas's 2D context, throwing when the platform has none. */
function canvas2dContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2d context unavailable for reaction marks");
  return ctx;
}

/** Creates one canvas-painted, camera-facing mark mesh on TOOL_PANELS_LAYER. */
export function createReactionMarks(scene: THREE.Scene, theme: ThemeSource): ReactionMarks {
  let palette = theme.readPalette();
  let hand: Hand = "right";
  let reducedMotion = false;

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

  let kind: MarkKind = "question";
  let side: MarkSide = "free";
  let wanted = false;
  let opacity = 0;
  let fade: Fade | null = null;
  let rayElapsed = RAYS_DRAW_DUR_S;
  let rayProgress = 1;

  let headBone: THREE.Object3D | null = null;
  const restHeadPos = new THREE.Vector3(0, 1.4, 0);
  let headHeight = DEFAULT_HEAD_HEIGHT_M;
  let headSamples: HeadSample[] = [];
  let restSilhouette: SilhouetteWorld = {
    minX: -0.11,
    maxX: 0.11,
    minY: 1.4,
    maxY: 1.62,
  };

  const point = new THREE.Vector3();
  const liveHeadPos = new THREE.Vector3();
  const projected = new THREE.Vector3();

  function repaint(): void {
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    if (kind === "question") paintQuestionMark(ctx, palette);
    else paintBulbMark(ctx, palette, rayProgress);
    texture.needsUpdate = true;
  }

  function startFade(target: 0 | 1): void {
    const dur = target > 0.5 ? ENTER_DUR_S : EXIT_DUR_S;
    if (Math.abs(target - opacity) <= 1e-4) {
      opacity = target;
      fade = null;
      return;
    }
    fade = { from: opacity, target, elapsed: 0, dur };
  }

  function startRays(): void {
    rayElapsed = reducedMotion ? RAYS_DRAW_DUR_S : 0;
    rayProgress = reducedMotion ? 1 : 0;
  }

  /** The screen silhouette of her head at rest, from the sampled head vertices or a fallback box. */
  function sampleHeadSilhouettePx(camera: THREE.PerspectiveCamera, useLive: boolean): SilhouettePx {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    const project = (world: THREE.Vector3): void => {
      projected.copy(world).project(camera);
      const px = (projected.x * 0.5 + 0.5) * STAGE_W;
      const py = (0.5 - projected.y * 0.5) * STAGE_H;
      minX = Math.min(minX, px);
      maxX = Math.max(maxX, px);
      minY = Math.min(minY, py);
      maxY = Math.max(maxY, py);
    };

    if (useLive && headSamples.length > 0) {
      for (const sample of headSamples) {
        if (readVertex(sample.mesh, sample.index, point)) project(point);
      }
    } else {
      const padX = 0.018;
      const xs = [restSilhouette.minX - padX, restSilhouette.maxX + padX];
      const ys = [restSilhouette.minY, restSilhouette.maxY];
      const z = restHeadPos.z + 0.04;
      for (const x of xs) {
        for (const y of ys) project(point.set(x, y, z));
      }
    }

    if (!Number.isFinite(minX)) return { minX: 150, maxX: 250, minY: 60, maxY: 160 };
    return { minX, maxX, minY, maxY };
  }

  const nearPoint = new THREE.Vector3();
  const farPoint = new THREE.Vector3();

  /** Converts a stage pixel to a world point at `worldZ`. */
  function unprojectAtZ(
    camera: THREE.PerspectiveCamera,
    px: number,
    py: number,
    worldZ: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    const ndcX = (px / STAGE_W) * 2 - 1;
    const ndcY = 1 - (py / STAGE_H) * 2;
    nearPoint.set(ndcX, ndcY, -1).unproject(camera);
    farPoint.set(ndcX, ndcY, 1).unproject(camera);
    const dz = farPoint.z - nearPoint.z;
    const t = Math.abs(dz) > 1e-6 ? (worldZ - nearPoint.z) / dz : 0;
    return out.copy(nearPoint).lerp(farPoint, t);
  }

  function place(camera: THREE.PerspectiveCamera): void {
    const metrics = metricsFor(kind);
    const useLive = !reducedMotion && headBone !== null;
    const silhouette = sampleHeadSilhouettePx(camera, useLive);

    let markZ = restHeadPos.z + 0.09;
    if (useLive && headBone) {
      headBone.getWorldPosition(liveHeadPos);
      markZ = liveHeadPos.z + 0.09;
    }

    const distanceToCamera = Math.max(0.2, Math.abs(camera.position.z - markZ));
    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    const pxPerMeter = STAGE_H / (2 * distanceToCamera * Math.tan(fovRad / 2));

    const minPlaneMeters = MIN_GLYPH_PX / metrics.glyphFrac / pxPerMeter;
    const basePlaneMeters = Math.max(headHeight * metrics.baseSizeMult, minPlaneMeters);
    const basePlanePx = basePlaneMeters * pxPerMeter;
    const innerHalfPx = basePlanePx * metrics.innerHalfFrac;
    const outerHalfPx = basePlanePx * metrics.outerHalfFrac;
    const vertHalfPx = basePlanePx * metrics.vertHalfFrac;

    const screenRight = (side === "free") === (hand === "right");
    const centerPxX = screenRight
      ? Math.min(
          silhouette.maxX + HEAD_CLEARANCE_PX + innerHalfPx,
          STAGE_W - WINDOW_MARGIN_PX - outerHalfPx,
        )
      : Math.max(silhouette.minX - HEAD_CLEARANCE_PX - innerHalfPx, WINDOW_MARGIN_PX + outerHalfPx);

    const headHeightPx = Math.max(40, silhouette.maxY - silhouette.minY);
    const centerPxY = Math.max(
      54 + vertHalfPx * 0.4,
      Math.min(silhouette.minY + headHeightPx * 0.24, STAGE_H - WINDOW_MARGIN_PX - vertHalfPx),
    );

    const risePx = reducedMotion ? 0 : (1 - opacity) * 8;
    unprojectAtZ(camera, centerPxX, centerPxY + risePx, markZ, mesh.position);

    const scaleFrom = kind === "bulb" ? BULB_SCALE_FROM : QUESTION_SCALE_FROM;
    const scaleMult = reducedMotion ? 1 : scaleFrom + (1 - scaleFrom) * opacity;
    mesh.scale.set(basePlaneMeters * scaleMult, basePlaneMeters * scaleMult, 1);
    mesh.quaternion.copy(camera.quaternion);
    mesh.updateMatrixWorld(true);
  }

  function computeRestSilhouette(): void {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const sample of headSamples) {
      if (!readVertex(sample.mesh, sample.index, point)) continue;
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
    if (Number.isFinite(minX)) {
      restSilhouette = { minX, maxX, minY, maxY };
    } else {
      const halfWidth = headHeight * 0.55;
      restSilhouette = {
        minX: restHeadPos.x - halfWidth,
        maxX: restHeadPos.x + halfWidth,
        minY: restHeadPos.y,
        maxY: restHeadPos.y + headHeight,
      };
    }
  }

  const stopThemeWatch = theme.watch(() => {
    palette = theme.readPalette();
    repaint();
  });

  function clear(): void {
    wanted = false;
    fade = null;
    opacity = 0;
    rayElapsed = RAYS_DRAW_DUR_S;
    rayProgress = 1;
    material.opacity = 0;
    mesh.visible = false;
  }

  repaint();

  return {
    onVrmLoaded(vrm) {
      headBone = vrm.humanoid?.getNormalizedBoneNode("head") ?? null;
      vrm.scene.updateMatrixWorld(true);

      const bounds = measureModelBounds(vrm);
      if (headBone) {
        headBone.getWorldPosition(restHeadPos);
      } else if (bounds) {
        restHeadPos.set(0, bounds.maxY - 0.24, 0);
      }

      if (bounds) {
        const bodyHeight = Math.max(0.9, bounds.maxY - bounds.minY);
        headHeight = THREE.MathUtils.clamp(
          bounds.maxY - restHeadPos.y,
          bodyHeight * 0.135,
          bodyHeight * 0.195,
        );
      } else {
        headHeight = DEFAULT_HEAD_HEIGHT_M;
      }

      headSamples = buildHeadSamples(
        vrm,
        restHeadPos.y,
        bounds?.maxY ?? restHeadPos.y + headHeight,
      );
      computeRestSilhouette();
    },

    onVrmDisposed() {
      headBone = null;
      headSamples = [];
      clear();
    },

    show(nextKind, nextSide) {
      const kindChanged = nextKind !== kind;
      kind = nextKind;
      side = nextSide;
      wanted = true;
      if (opacity <= 0.01 || kindChanged) {
        startRays();
        repaint();
      }
      startFade(1);
    },

    hide() {
      wanted = false;
      startFade(0);
    },

    setHand(nextHand) {
      hand = nextHand;
    },

    setReducedMotion(reduced) {
      reducedMotion = reduced;
    },

    step(dt, camera) {
      if (fade) {
        fade.elapsed += dt;
        const progress = Math.min(1, fade.elapsed / Math.max(1e-5, fade.dur));
        opacity = fade.from + (fade.target - fade.from) * surfaceEase(progress);
        if (progress >= 1) {
          opacity = fade.target;
          fade = null;
        }
      }

      if (kind === "bulb" && wanted && rayProgress < 1) {
        rayElapsed = Math.min(RAYS_DRAW_DUR_S, rayElapsed + dt);
        const nextRay = reducedMotion ? 1 : surfaceEase(rayElapsed / RAYS_DRAW_DUR_S);
        if (nextRay !== rayProgress) {
          rayProgress = nextRay;
          repaint();
        }
      }

      material.opacity = opacity;
      mesh.visible = opacity > 0.01;
      if (!mesh.visible) return;

      place(camera);
    },

    isAnimating() {
      return fade !== null || (kind === "bulb" && wanted && rayProgress < 1);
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
