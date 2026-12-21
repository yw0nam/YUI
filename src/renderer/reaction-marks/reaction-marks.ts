/** Reaction marks — the question mark and the light bulb beside her head while tool panels show, drawn like the ring line on the tool panels' layer. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { clamp01, surfaceEase } from "../tool-panels/easing";
import type { ToolPanelPalette } from "../tool-panels/palette";
import { PANEL_RENDER_ORDER } from "../tool-panels/panel-art";
import { type Hand, type MarkSide, TOOL_PANELS_LAYER } from "../tool-panels/presentation";
import type { ThemeSource } from "../tool-panels/theme";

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
const ENTER_DUR_S = 0.2;
const EXIT_DUR_S = 0.16;
const RAYS_DRAW_DUR_S = 0.24;
const QUESTION_SCALE_FROM = 0.92;
const BULB_SCALE_FROM = 0.9;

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
/** Above the tool panels' render order, so a mark draws over them. */
const MARK_RENDER_ORDER = PANEL_RENDER_ORDER + 1;

const DEFAULT_HEAD_HEIGHT_M = 0.22;
const HEAD_VERTEX_SAMPLES = 800;
const HEAD_MAX_X_M = 0.34;
const HEAD_BOTTOM_M = 0.02;
/** Neutral mark tones from the mock that the palette has no role for. */
const MARK_SHADOW = "rgba(18, 13, 9, 0.50)";
const MARK_INNER_RIM = "rgba(252, 245, 232, 0.42)";
const MARK_GLINT = "rgba(254, 249, 238, 0.62)";

interface MarkMetrics {
  baseSizeMult: number;
  glyphFrac: number;
  innerHalfFrac: number;
  vertHalfFrac: number;
}

const QUESTION_METRICS: MarkMetrics = {
  baseSizeMult: 0.72,
  glyphFrac: 322 / 512,
  innerHalfFrac: 116 / 512,
  vertHalfFrac: 204 / 512,
};

const BULB_METRICS: MarkMetrics = {
  baseSizeMult: 0.82,
  glyphFrac: 318 / 512,
  innerHalfFrac: 176 / 512,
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

interface StrokeLayer {
  readonly color: string | CanvasGradient;
  readonly width: number;
  /** Radius of the dot filled under the hook for this layer. */
  readonly dotRadius?: number;
}

interface TracedPass {
  readonly trace: () => void;
  /** Renders the pass thinner than the layer's main stroke. */
  readonly widthScale?: number;
}

/** Strokes each traced pass once per layer, darkest and widest first. */
function paintInLayers(
  ctx: CanvasRenderingContext2D,
  layers: readonly StrokeLayer[],
  passes: readonly TracedPass[],
  dot?: { readonly x: number; readonly y: number },
): void {
  for (const layer of layers) {
    for (const pass of passes) {
      ctx.strokeStyle = layer.color;
      ctx.lineWidth = layer.width * (pass.widthScale ?? 1);
      pass.trace();
      ctx.stroke();
    }
    if (dot && layer.dotRadius !== undefined) {
      ctx.fillStyle = layer.color;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, layer.dotRadius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Lifts the accent towards white for the main stroke's top stop. */
function lighterAccent(theme: ThemeSource, accent: string): string {
  const color = theme.toThreeColor(accent).lerp(new THREE.Color(1, 1, 1), 0.32);
  return `#${color.getHexString()}`;
}

/** Paints the question mark in the ring line's shadow, under stroke, rim, gradient and glints. */
function paintQuestionMark(
  ctx: CanvasRenderingContext2D,
  palette: ToolPanelPalette,
  mainColor: string,
): void {
  const cx = 256;
  const cy = 246;
  const scale = 1.06;
  const dotY = cy + 132 * scale;

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.save();
  ctx.shadowColor = MARK_SHADOW;
  ctx.shadowBlur = 24;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 10;
  ctx.strokeStyle = palette.ringUnderStroke;
  ctx.lineWidth = 82;
  traceQuestionHook(ctx, cx, cy, scale);
  ctx.stroke();
  ctx.fillStyle = palette.ringUnderStroke;
  ctx.beginPath();
  ctx.arc(cx, dotY, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const gradient = ctx.createLinearGradient(0, cy - 140 * scale, 0, dotY + 30);
  gradient.addColorStop(0, mainColor);
  gradient.addColorStop(1, palette.accent);

  paintInLayers(
    ctx,
    [
      { color: palette.ringUnderStroke, width: 78, dotRadius: 42 },
      { color: MARK_INNER_RIM, width: 50, dotRadius: 27 },
      { color: gradient, width: 42, dotRadius: 23 },
    ],
    [{ trace: () => traceQuestionHook(ctx, cx, cy, scale) }],
    { x: cx, y: dotY },
  );

  ctx.save();
  ctx.strokeStyle = MARK_GLINT;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(cx - 50 * scale, cy - 94 * scale);
  ctx.bezierCurveTo(
    cx - 34 * scale,
    cy - 130 * scale,
    cx + 22 * scale,
    cy - 134 * scale,
    cx + 48 * scale,
    cy - 104 * scale,
  );
  ctx.stroke();
  ctx.fillStyle = MARK_GLINT;
  ctx.beginPath();
  ctx.arc(cx - 6, dotY - 7, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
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

/** Paints the light bulb in the ring line's shadow, under stroke, rim, gradient and filament. */
function paintBulbMark(
  ctx: CanvasRenderingContext2D,
  palette: ToolPanelPalette,
  mainColor: string,
  rayProgress: number,
): void {
  const cx = 256;
  const cy = 292;
  const k = clamp01(rayProgress);

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const globe = () => traceBulbBody(ctx, cx, cy);
  const base = () => traceBulbBase(ctx, cx, cy);
  const rays = () => traceBulbRays(ctx, cx, cy, k);

  ctx.save();
  ctx.shadowColor = MARK_SHADOW;
  ctx.shadowBlur = 22;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 10;
  ctx.strokeStyle = palette.ringUnderStroke;
  ctx.lineWidth = 62;
  globe();
  ctx.stroke();
  base();
  ctx.stroke();
  if (k > 0.01) {
    ctx.lineWidth = 58 * 0.86;
    rays();
    ctx.stroke();
  }
  ctx.restore();

  const gradient = ctx.createLinearGradient(0, cy - 156, 0, cy + 152);
  gradient.addColorStop(0, mainColor);
  gradient.addColorStop(1, palette.accent);

  const passes: TracedPass[] = [{ trace: globe }, { trace: base }];
  if (k > 0.01) passes.push({ trace: rays, widthScale: 0.84 });

  paintInLayers(
    ctx,
    [
      { color: palette.ringUnderStroke, width: 58 },
      { color: MARK_INNER_RIM, width: 36 },
      { color: gradient, width: 28 },
    ],
    passes,
  );

  ctx.save();
  ctx.strokeStyle = MARK_GLINT;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(cx - 56, cy - 68);
  ctx.bezierCurveTo(cx - 54, cy - 104, cx - 22, cy - 122, cx + 10, cy - 118);
  ctx.stroke();
  ctx.restore();
}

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
export function createReactionMarks(deps: {
  scene: THREE.Scene;
  theme: ThemeSource;
  mountWidth(): number;
  mountHeight(): number;
}): ReactionMarks {
  const { scene, theme, mountWidth, mountHeight } = deps;
  let palette = theme.readPalette();
  let mainColor = lighterAccent(theme, palette.accent);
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
  let fadeProgress = 0;
  let fadeTarget: 0 | 1 = 0;
  let pendingSwap: { kind: MarkKind; side: MarkSide } | null = null;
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
    if (kind === "question") paintQuestionMark(ctx, palette, mainColor);
    else paintBulbMark(ctx, palette, mainColor, rayProgress);
    texture.needsUpdate = true;
  }

  function startRays(): void {
    rayElapsed = reducedMotion ? RAYS_DRAW_DUR_S : 0;
    rayProgress = reducedMotion ? 1 : 0;
  }

  /** Swaps in the queued kind and side once the old mark has faded out. */
  function applyPendingSwap(): void {
    if (!pendingSwap) return;
    kind = pendingSwap.kind;
    side = pendingSwap.side;
    pendingSwap = null;
    startRays();
    repaint();
    fadeTarget = 1;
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

  function place(camera: THREE.PerspectiveCamera, opacity: number): void {
    const width = Math.max(1, mountWidth());
    const height = Math.max(1, mountHeight());
    const metrics = metricsFor(kind);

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

    const screenRight = (side === "free") === (hand === "right");
    const centerPxX = screenRight
      ? Math.min(
          silhouette.maxX + HEAD_CLEARANCE_PX + innerHalfPx,
          width - WINDOW_MARGIN_PX - innerHalfPx,
        )
      : Math.max(silhouette.minX - HEAD_CLEARANCE_PX - innerHalfPx, WINDOW_MARGIN_PX + innerHalfPx);

    const headHeightPx = Math.max(HEAD_MIN_HEIGHT_PX, silhouette.maxY - silhouette.minY);
    const centerPxY = Math.max(
      MARK_TOP_MIN_PX + vertHalfPx * 0.4,
      Math.min(silhouette.minY + headHeightPx * 0.24, height - WINDOW_MARGIN_PX - vertHalfPx),
    );

    const risePx = reducedMotion ? 0 : (1 - opacity) * 8;
    unprojectAtZ(camera, centerPxX, centerPxY + risePx, markZ, width, height, mesh.position);

    const scaleFrom = kind === "bulb" ? BULB_SCALE_FROM : QUESTION_SCALE_FROM;
    const scaleMult = reducedMotion ? 1 : scaleFrom + (1 - scaleFrom) * opacity;
    mesh.scale.set(basePlaneMeters * scaleMult, basePlaneMeters * scaleMult, 1);
    mesh.quaternion.copy(camera.quaternion);
    mesh.updateMatrixWorld(true);
  }

  const stopThemeWatch = theme.watch(() => {
    palette = theme.readPalette();
    mainColor = lighterAccent(theme, palette.accent);
    repaint();
  });

  function clear(): void {
    wanted = false;
    fadeProgress = 0;
    fadeTarget = 0;
    pendingSwap = null;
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
    },

    onVrmDisposed() {
      headBone = null;
      clear();
    },

    show(nextKind, nextSide) {
      wanted = true;
      if (nextKind === kind && nextSide === side) {
        pendingSwap = null;
        if (fadeProgress <= 0.01) {
          startRays();
          repaint();
        }
        fadeTarget = 1;
        return;
      }
      if (fadeProgress <= 0.01) {
        kind = nextKind;
        side = nextSide;
        pendingSwap = null;
        startRays();
        repaint();
        fadeTarget = 1;
        return;
      }
      pendingSwap = { kind: nextKind, side: nextSide };
      fadeTarget = 0;
    },

    hide() {
      wanted = false;
      pendingSwap = null;
      fadeTarget = 0;
    },

    setHand(nextHand) {
      hand = nextHand;
    },

    setReducedMotion(reduced) {
      reducedMotion = reduced;
    },

    step(dt, camera) {
      if (fadeProgress !== fadeTarget) {
        const duration = fadeTarget === 1 ? ENTER_DUR_S : EXIT_DUR_S;
        const delta = dt / duration;
        fadeProgress =
          fadeTarget === 1 ? Math.min(1, fadeProgress + delta) : Math.max(0, fadeProgress - delta);
        if (fadeProgress === 0 && pendingSwap) applyPendingSwap();
      }

      if (kind === "bulb" && wanted && fadeTarget === 1 && rayProgress < 1) {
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
    },

    isAnimating() {
      return (
        fadeProgress !== fadeTarget ||
        pendingSwap !== null ||
        (kind === "bulb" && wanted && rayProgress < 1)
      );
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
