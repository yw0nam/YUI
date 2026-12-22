/** Canvas 2D painters and layout metrics for all ten Reaction marks on a 512x512 canvas. */

import * as THREE from "three";
import type { ReactionMarkId } from "../../contract";
import { clamp01 } from "../tool-panels/easing";
import type { ToolPanelPalette } from "../tool-panels/palette";
import type { ThemeSource } from "../tool-panels/theme";

export const CANVAS_SIZE = 512;

export type MarkAnchor = "head" | "cheek";
export type MarkPaletteRole = "accent" | "red" | "pink";

export interface MarkMetrics {
  readonly baseSizeMult: number;
  readonly glyphFrac: number;
  readonly innerHalfFrac: number;
  readonly vertHalfFrac: number;
  readonly anchor: MarkAnchor;
  readonly palette: MarkPaletteRole;
  readonly enterTiltRad: number;
  readonly scaleFrom: number;
}

export interface MarkPaintContext {
  readonly ctx: CanvasRenderingContext2D;
  readonly palette: ToolPanelPalette;
  readonly theme: ThemeSource;
  readonly isHearth: boolean;
  readonly accentTop: string;
  readonly rayProgress: number;
}

const DEG_TO_RAD = Math.PI / 180;

/** Layout bounds, anchor, palette role, and entrance motion per Reaction mark. */
export const MARK_METRICS: Record<ReactionMarkId, MarkMetrics> = {
  anger: {
    baseSizeMult: 0.74,
    glyphFrac: 390 / CANVAS_SIZE,
    innerHalfFrac: 195 / CANVAS_SIZE,
    vertHalfFrac: 195 / CANVAS_SIZE,
    anchor: "head",
    palette: "red",
    enterTiltRad: -6 * DEG_TO_RAD,
    scaleFrom: 0.92,
  },
  exclamation: {
    baseSizeMult: 0.72,
    glyphFrac: 368 / CANVAS_SIZE,
    innerHalfFrac: 96 / CANVAS_SIZE,
    vertHalfFrac: 184 / CANVAS_SIZE,
    anchor: "head",
    palette: "accent",
    enterTiltRad: 4 * DEG_TO_RAD,
    scaleFrom: 0.92,
  },
  ellipsis: {
    baseSizeMult: 0.76,
    glyphFrac: 228 / CANVAS_SIZE,
    innerHalfFrac: 229 / CANVAS_SIZE,
    vertHalfFrac: 114 / CANVAS_SIZE,
    anchor: "head",
    palette: "accent",
    enterTiltRad: 0,
    scaleFrom: 0.92,
  },
  blush: {
    baseSizeMult: 0.7,
    glyphFrac: 286 / CANVAS_SIZE,
    innerHalfFrac: 197 / CANVAS_SIZE,
    vertHalfFrac: 143 / CANVAS_SIZE,
    anchor: "cheek",
    palette: "pink",
    enterTiltRad: 0,
    scaleFrom: 0.92,
  },
  sweat: {
    baseSizeMult: 0.72,
    glyphFrac: 412 / CANVAS_SIZE,
    innerHalfFrac: 142 / CANVAS_SIZE,
    vertHalfFrac: 206 / CANVAS_SIZE,
    anchor: "head",
    palette: "accent",
    enterTiltRad: 0,
    scaleFrom: 0.92,
  },
  zzz: {
    baseSizeMult: 0.78,
    glyphFrac: 391 / CANVAS_SIZE,
    innerHalfFrac: 212 / CANVAS_SIZE,
    vertHalfFrac: 196 / CANVAS_SIZE,
    anchor: "head",
    palette: "accent",
    enterTiltRad: 0,
    scaleFrom: 0.92,
  },
  note: {
    baseSizeMult: 0.74,
    glyphFrac: 374 / CANVAS_SIZE,
    innerHalfFrac: 162 / CANVAS_SIZE,
    vertHalfFrac: 187 / CANVAS_SIZE,
    anchor: "head",
    palette: "accent",
    enterTiltRad: -5 * DEG_TO_RAD,
    scaleFrom: 0.92,
  },
  heart: {
    baseSizeMult: 0.74,
    glyphFrac: 376 / CANVAS_SIZE,
    innerHalfFrac: 192 / CANVAS_SIZE,
    vertHalfFrac: 188 / CANVAS_SIZE,
    anchor: "head",
    palette: "pink",
    enterTiltRad: -4 * DEG_TO_RAD,
    scaleFrom: 0.92,
  },
  question: {
    baseSizeMult: 0.72,
    glyphFrac: 322 / CANVAS_SIZE,
    innerHalfFrac: 116 / CANVAS_SIZE,
    vertHalfFrac: 204 / CANVAS_SIZE,
    anchor: "head",
    palette: "accent",
    enterTiltRad: 0,
    scaleFrom: 0.92,
  },
  bulb: {
    baseSizeMult: 0.82,
    glyphFrac: 318 / CANVAS_SIZE,
    innerHalfFrac: 176 / CANVAS_SIZE,
    vertHalfFrac: 218 / CANVAS_SIZE,
    anchor: "head",
    palette: "accent",
    enterTiltRad: 0,
    scaleFrom: 0.9,
  },
};

/** Neutral shadow, ivory rim, and specular glint shared by all ten marks. */
const MARK_SHADOW = "oklch(0.18 0.02 65 / 0.48)";
const MARK_INNER_RIM = "oklch(0.97 0.018 84 / 0.46)";
const MARK_GLINT = "oklch(0.985 0.015 86 / 0.68)";

/** Scoped anger-red gradient stops for Dawn and Hearth. */
const ANGER_RED_DAWN_TOP = "oklch(0.73 0.16 30)";
const ANGER_RED_DAWN_BOTTOM = "oklch(0.58 0.20 26)";
const ANGER_RED_HEARTH_TOP = "oklch(0.81 0.14 30)";
const ANGER_RED_HEARTH_BOTTOM = "oklch(0.68 0.19 26)";

/** Rose-pink gradient stops matching --yui-heart-rose in Dawn and Hearth. */
const MARK_PINK_DAWN_TOP = "oklch(0.83 0.11 14)";
const MARK_PINK_DAWN_BOTTOM = "oklch(0.66 0.18 10)";
const MARK_PINK_HEARTH_TOP = "oklch(0.87 0.08 14)";
const MARK_PINK_HEARTH_BOTTOM = "oklch(0.72 0.16 10)";

const TAU = Math.PI * 2;
const SHADOW_BLUR = 22;
const QUESTION_SHADOW_BLUR = 24;
const SHADOW_OFFSET_Y = 10;

/** Lifts the accent towards white for the accent gradient's top stop. */
export function lighterAccent(theme: ThemeSource, accent: string): string {
  const color = theme.toThreeColor(accent).lerp(new THREE.Color(1, 1, 1), 0.32);
  return `#${color.getHexString()}`;
}

/** Builds a top-to-bottom fill gradient for one palette role across [y0, y1]. */
function roleGradient(
  paint: MarkPaintContext,
  role: MarkPaletteRole,
  y0: number,
  y1: number,
): CanvasGradient {
  const { ctx, palette, isHearth, accentTop } = paint;
  const gradient = ctx.createLinearGradient(0, y0, 0, y1);
  if (role === "red") {
    gradient.addColorStop(0, isHearth ? ANGER_RED_HEARTH_TOP : ANGER_RED_DAWN_TOP);
    gradient.addColorStop(1, isHearth ? ANGER_RED_HEARTH_BOTTOM : ANGER_RED_DAWN_BOTTOM);
  } else if (role === "pink") {
    gradient.addColorStop(0, isHearth ? MARK_PINK_HEARTH_TOP : MARK_PINK_DAWN_TOP);
    gradient.addColorStop(1, isHearth ? MARK_PINK_HEARTH_BOTTOM : MARK_PINK_DAWN_BOTTOM);
  } else {
    gradient.addColorStop(0, accentTop);
    gradient.addColorStop(1, palette.accent);
  }
  return gradient;
}

/** Runs `draw` under the mark drop shadow and restores the context afterwards. */
function withShadow(ctx: CanvasRenderingContext2D, blur: number, draw: () => void): void {
  ctx.save();
  ctx.shadowColor = MARK_SHADOW;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = SHADOW_OFFSET_Y;
  draw();
  ctx.restore();
}

/** Traces and strokes one path with the given paint and width. */
function strokePath(
  ctx: CanvasRenderingContext2D,
  trace: () => void,
  color: string | CanvasGradient,
  width: number,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  trace();
  ctx.stroke();
}

/** Traces, fills, and strokes one closed shape with the given paint and width. */
function fillAndStrokePath(
  ctx: CanvasRenderingContext2D,
  trace: () => void,
  color: string | CanvasGradient,
  width: number,
): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  trace();
  ctx.fill();
  ctx.stroke();
}

/** Fills one circle at (x, y) with radius `r`. */
function fillDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string | CanvasGradient,
): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

/** Paints shadow, dark under-stroke, ivory rim, and gradient core for a single filled silhouette. */
function paintFilledLayers(
  ctx: CanvasRenderingContext2D,
  trace: () => void,
  underColor: string,
  coreGradient: CanvasGradient,
  widths: readonly [number, number, number],
): void {
  const [underWidth, rimWidth, coreWidth] = widths;
  withShadow(ctx, SHADOW_BLUR, () => fillAndStrokePath(ctx, trace, underColor, underWidth));
  fillAndStrokePath(ctx, trace, underColor, underWidth);
  fillAndStrokePath(ctx, trace, MARK_INNER_RIM, rimWidth);
  fillAndStrokePath(ctx, trace, coreGradient, coreWidth);
}

/** Traces the humanist question-mark hook centered on (cx, cy). */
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

/** Paints the question mark in shadow, under-stroke, rim, accent gradient, and glint. */
function paintQuestion(paint: MarkPaintContext): void {
  const { ctx, palette } = paint;
  const cx = 256;
  const cy = 246;
  const scale = 1.06;
  const dotY = cy + 132 * scale;
  const under = palette.ringUnderStroke;
  const hook = () => traceQuestionHook(ctx, cx, cy, scale);

  withShadow(ctx, QUESTION_SHADOW_BLUR, () => {
    strokePath(ctx, hook, under, 78);
    fillDot(ctx, cx, dotY, 42, under);
  });

  const gradient = roleGradient(paint, "accent", cy - 140 * scale, dotY + 30);
  const layers: ReadonlyArray<readonly [string | CanvasGradient, number, number]> = [
    [under, 78, 42],
    [MARK_INNER_RIM, 50, 27],
    [gradient, 42, 23],
  ];
  for (const [color, width, dotRadius] of layers) {
    strokePath(ctx, hook, color, width);
    fillDot(ctx, cx, dotY, dotRadius, color);
  }

  strokePath(
    ctx,
    () => {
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
    },
    MARK_GLINT,
    9,
  );
  fillDot(ctx, cx - 6, dotY - 7, 6.5, MARK_GLINT);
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

/** Traces the two screw-base cap lines below the bulb neck as their own path. */
function traceBulbBase(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.beginPath();
  ctx.moveTo(cx - 36, cy + 114);
  ctx.lineTo(cx + 36, cy + 114);
  ctx.moveTo(cx - 20, cy + 148);
  ctx.lineTo(cx + 20, cy + 148);
}

/** Traces the three crown rays outward from the bulb dome by `progress`. */
function traceBulbRays(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  progress: number,
): void {
  const domeCenterY = cy - 52;
  const innerRadius = 142;
  const endRadius = innerRadius + 46 * progress;
  const angles = [-Math.PI / 2 - 0.78, -Math.PI / 2, -Math.PI / 2 + 0.78];
  ctx.beginPath();
  for (const angle of angles) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    ctx.moveTo(cx + cos * innerRadius, domeCenterY + sin * innerRadius);
    ctx.lineTo(cx + cos * endRadius, domeCenterY + sin * endRadius);
  }
}

/** Paints the light bulb with separate globe, base, and crown-ray passes. */
function paintBulb(paint: MarkPaintContext): void {
  const { ctx, palette, rayProgress } = paint;
  const cx = 256;
  const cy = 292;
  const k = clamp01(rayProgress);
  const hasRays = k > 0.01;
  const under = palette.ringUnderStroke;

  const globe = () => traceBulbBody(ctx, cx, cy);
  const base = () => traceBulbBase(ctx, cx, cy);
  const rays = () => traceBulbRays(ctx, cx, cy, k);

  withShadow(ctx, SHADOW_BLUR, () => {
    strokePath(ctx, globe, under, 68);
    strokePath(ctx, base, under, 64);
    if (hasRays) strokePath(ctx, rays, under, 56);
  });

  const gradient = roleGradient(paint, "accent", cy - 156, cy + 152);
  const layers: ReadonlyArray<readonly [string | CanvasGradient, number, number, number]> = [
    [under, 68, 64, 56],
    [MARK_INNER_RIM, 44, 42, 37],
    [gradient, 34, 34, 29],
  ];
  for (const [color, globeWidth, baseWidth, rayWidth] of layers) {
    strokePath(ctx, globe, color, globeWidth);
    strokePath(ctx, base, color, baseWidth);
    if (hasRays) strokePath(ctx, rays, color, rayWidth);
  }

  strokePath(
    ctx,
    () => {
      ctx.beginPath();
      ctx.moveTo(cx - 56, cy - 68);
      ctx.bezierCurveTo(cx - 54, cy - 104, cx - 22, cy - 122, cx + 10, cy - 118);
    },
    MARK_GLINT,
    9.5,
  );
}

/** Traces the four concave manga vein arcs around a clear center. */
function traceAngerArcs(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(96, 200);
  ctx.quadraticCurveTo(200, 200, 200, 96);
  ctx.moveTo(312, 96);
  ctx.quadraticCurveTo(312, 200, 416, 200);
  ctx.moveTo(416, 312);
  ctx.quadraticCurveTo(312, 312, 312, 416);
  ctx.moveTo(200, 416);
  ctx.quadraticCurveTo(200, 312, 96, 312);
}

/** Paints the anger vein symbol rotated -8 degrees in scoped red. */
function paintAnger(paint: MarkPaintContext): void {
  const { ctx, palette } = paint;
  const under = palette.ringUnderStroke;
  const arcs = () => traceAngerArcs(ctx);

  ctx.save();
  ctx.translate(256, 256);
  ctx.rotate(-8 * DEG_TO_RAD);
  ctx.translate(-256, -256);

  withShadow(ctx, SHADOW_BLUR, () => strokePath(ctx, arcs, under, 70));

  const gradient = roleGradient(paint, "red", 96, 416);
  strokePath(ctx, arcs, under, 70);
  strokePath(ctx, arcs, MARK_INNER_RIM, 46);
  strokePath(ctx, arcs, gradient, 36);

  strokePath(
    ctx,
    () => {
      ctx.beginPath();
      ctx.moveTo(122, 193);
      ctx.quadraticCurveTo(182, 192, 194, 138);
    },
    MARK_GLINT,
    9.5,
  );
  strokePath(
    ctx,
    () => {
      ctx.beginPath();
      ctx.moveTo(309, 124);
      ctx.quadraticCurveTo(314, 176, 364, 194);
    },
    MARK_GLINT,
    9,
  );

  ctx.restore();
}

/** Traces the tapered rounded exclamation stem. */
function traceExclamationStem(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(244, 106);
  ctx.bezierCurveTo(244, 96, 268, 96, 268, 106);
  ctx.lineTo(261, 280);
  ctx.bezierCurveTo(260, 288, 252, 288, 251, 280);
  ctx.closePath();
}

/** Paints the exclamation mark with tapered stem and dot in theme accent. */
function paintExclamation(paint: MarkPaintContext): void {
  const { ctx, palette } = paint;
  const under = palette.ringUnderStroke;
  const dotY = 392;
  const stem = () => traceExclamationStem(ctx);

  withShadow(ctx, SHADOW_BLUR, () => {
    fillAndStrokePath(ctx, stem, under, 62);
    fillDot(ctx, 256, dotY, 44, under);
  });

  const gradient = roleGradient(paint, "accent", 86, 420);
  const layers: ReadonlyArray<readonly [string | CanvasGradient, number, number]> = [
    [under, 62, 44],
    [MARK_INNER_RIM, 34, 30],
    [gradient, 24, 25],
  ];
  for (const [color, stemWidth, dotRadius] of layers) {
    fillAndStrokePath(ctx, stem, color, stemWidth);
    fillDot(ctx, 256, dotY, dotRadius, color);
  }

  strokePath(
    ctx,
    () => {
      ctx.beginPath();
      ctx.moveTo(246, 112);
      ctx.lineTo(249, 182);
    },
    MARK_GLINT,
    9.5,
  );
  fillDot(ctx, 249, dotY - 7, 7, MARK_GLINT);
}

/** Paints the three spaced ellipsis dots in theme accent. */
function paintEllipsis(paint: MarkPaintContext): void {
  const { ctx, palette } = paint;
  const under = palette.ringUnderStroke;
  const centers = [84, 256, 428] as const;
  const cy = 256;

  withShadow(ctx, SHADOW_BLUR, () => {
    for (const x of centers) fillDot(ctx, x, cy, 57, under);
  });

  const gradient = roleGradient(paint, "accent", cy - 40, cy + 40);
  const layers: ReadonlyArray<readonly [string | CanvasGradient, number]> = [
    [under, 57],
    [MARK_INNER_RIM, 46],
    [gradient, 40],
  ];
  for (const [color, radius] of layers) {
    for (const x of centers) fillDot(ctx, x, cy, radius, color);
  }
  for (const x of centers) fillDot(ctx, x - 12, cy - 12, 9, MARK_GLINT);
}

/** Traces the three slanted cheek blush lines. */
function traceBlushLines(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(94, 344);
  ctx.lineTo(160, 176);
  ctx.moveTo(216, 364);
  ctx.lineTo(296, 148);
  ctx.moveTo(352, 344);
  ctx.lineTo(418, 176);
}

/** Paints the three slanted blush strokes in rose-pink. */
function paintBlush(paint: MarkPaintContext): void {
  const { ctx, palette } = paint;
  const under = palette.ringUnderStroke;
  const lines = () => traceBlushLines(ctx);

  withShadow(ctx, SHADOW_BLUR, () => strokePath(ctx, lines, under, 70));

  const gradient = roleGradient(paint, "pink", 148, 364);
  strokePath(ctx, lines, under, 70);
  strokePath(ctx, lines, MARK_INNER_RIM, 46);
  strokePath(ctx, lines, gradient, 36);

  strokePath(
    ctx,
    () => {
      ctx.beginPath();
      ctx.moveTo(136, 222);
      ctx.lineTo(152, 182);
      ctx.moveTo(266, 212);
      ctx.lineTo(286, 158);
      ctx.moveTo(394, 222);
      ctx.lineTo(410, 182);
    },
    MARK_GLINT,
    9,
  );
}

/** Traces the plump tapered teardrop silhouette. */
function traceSweatDrop(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(256, 82);
  ctx.bezierCurveTo(256, 82, 366, 232, 366, 326);
  ctx.bezierCurveTo(366, 388, 318, 430, 256, 430);
  ctx.bezierCurveTo(194, 430, 146, 388, 146, 326);
  ctx.bezierCurveTo(146, 232, 256, 82, 256, 82);
  ctx.closePath();
}

/** Paints the sweat teardrop in theme accent with liquid belly specular sheen. */
function paintSweat(paint: MarkPaintContext): void {
  const { ctx, palette } = paint;
  const gradient = roleGradient(paint, "accent", 82, 430);
  paintFilledLayers(
    ctx,
    () => traceSweatDrop(ctx),
    palette.ringUnderStroke,
    gradient,
    [64, 28, 12],
  );

  strokePath(
    ctx,
    () => {
      ctx.beginPath();
      ctx.moveTo(192, 320);
      ctx.bezierCurveTo(190, 360, 212, 390, 242, 396);
    },
    MARK_GLINT,
    14,
  );
  fillDot(ctx, 206, 272, 9, MARK_GLINT);
}

/** Traces the smaller lower-left Z glyph. */
function traceZzzSmall(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(76, 286);
  ctx.lineTo(200, 286);
  ctx.lineTo(76, 410);
  ctx.lineTo(200, 410);
}

/** Traces the larger upper-right Z glyph. */
function traceZzzLarge(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(274, 88);
  ctx.lineTo(430, 88);
  ctx.lineTo(274, 236);
  ctx.lineTo(430, 236);
}

/** Paints the two ascending sleeping Z glyphs in theme accent. */
function paintZzz(paint: MarkPaintContext): void {
  const { ctx, palette } = paint;
  const under = palette.ringUnderStroke;
  const small = () => traceZzzSmall(ctx);
  const large = () => traceZzzLarge(ctx);

  withShadow(ctx, SHADOW_BLUR, () => {
    strokePath(ctx, small, under, 66);
    strokePath(ctx, large, under, 72);
  });

  strokePath(ctx, small, under, 66);
  strokePath(ctx, large, under, 72);
  strokePath(ctx, small, MARK_INNER_RIM, 44);
  strokePath(ctx, large, MARK_INNER_RIM, 48);
  strokePath(ctx, small, roleGradient(paint, "accent", 286, 410), 34);
  strokePath(ctx, large, roleGradient(paint, "accent", 88, 236), 38);

  strokePath(
    ctx,
    () => {
      ctx.beginPath();
      ctx.moveTo(92, 278);
      ctx.lineTo(176, 278);
    },
    MARK_GLINT,
    8.5,
  );
  strokePath(
    ctx,
    () => {
      ctx.beginPath();
      ctx.moveTo(294, 79);
      ctx.lineTo(404, 79);
    },
    MARK_GLINT,
    9.5,
  );
}

/** Traces the tilted oval note head. */
function traceNoteHead(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.ellipse(188, 364, 58, 44, -18 * DEG_TO_RAD, 0, TAU);
}

/** Traces the vertical note stem and sweeping flag. */
function traceNoteStem(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(240, 348);
  ctx.lineTo(240, 100);
  ctx.bezierCurveTo(292, 108, 368, 144, 368, 214);
  ctx.bezierCurveTo(368, 248, 348, 272, 322, 286);
}

/** Paints the single eighth note in theme accent. */
function paintNote(paint: MarkPaintContext): void {
  const { ctx, palette } = paint;
  const under = palette.ringUnderStroke;
  const head = () => traceNoteHead(ctx);
  const stem = () => traceNoteStem(ctx);

  withShadow(ctx, SHADOW_BLUR, () => {
    fillAndStrokePath(ctx, head, under, 58);
    strokePath(ctx, stem, under, 72);
  });

  const gradient = roleGradient(paint, "accent", 100, 414);
  const layers: ReadonlyArray<readonly [string | CanvasGradient, number, number]> = [
    [under, 58, 72],
    [MARK_INNER_RIM, 24, 48],
    [gradient, 10, 38],
  ];
  for (const [color, headWidth, stemWidth] of layers) {
    fillAndStrokePath(ctx, head, color, headWidth);
    strokePath(ctx, stem, color, stemWidth);
  }

  strokePath(
    ctx,
    () => {
      ctx.beginPath();
      ctx.moveTo(154, 354);
      ctx.bezierCurveTo(162, 336, 190, 328, 212, 336);
    },
    MARK_GLINT,
    10,
  );
  strokePath(
    ctx,
    () => {
      ctx.beginPath();
      ctx.moveTo(262, 112);
      ctx.bezierCurveTo(300, 122, 336, 144, 350, 174);
    },
    MARK_GLINT,
    9.5,
  );
}

/** Traces the symmetrical heart silhouette. */
function traceHeart(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(256, 416);
  ctx.bezierCurveTo(232, 394, 96, 306, 96, 204);
  ctx.bezierCurveTo(96, 142, 144, 104, 194, 104);
  ctx.bezierCurveTo(228, 104, 246, 124, 256, 148);
  ctx.bezierCurveTo(266, 124, 284, 104, 318, 104);
  ctx.bezierCurveTo(368, 104, 416, 142, 416, 204);
  ctx.bezierCurveTo(416, 306, 280, 394, 256, 416);
  ctx.closePath();
}

/** Paints the heart mark in rose-pink with left-lobe specular gloss. */
function paintHeart(paint: MarkPaintContext): void {
  const { ctx, palette } = paint;
  const gradient = roleGradient(paint, "pink", 104, 416);
  paintFilledLayers(ctx, () => traceHeart(ctx), palette.ringUnderStroke, gradient, [64, 28, 12]);

  strokePath(
    ctx,
    () => {
      ctx.beginPath();
      ctx.moveTo(138, 198);
      ctx.bezierCurveTo(138, 164, 164, 142, 196, 142);
    },
    MARK_GLINT,
    14,
  );
  fillDot(ctx, 150, 234, 8, MARK_GLINT);
}

const MARK_PAINTERS: Record<ReactionMarkId, (paint: MarkPaintContext) => void> = {
  anger: paintAnger,
  exclamation: paintExclamation,
  ellipsis: paintEllipsis,
  blush: paintBlush,
  sweat: paintSweat,
  zzz: paintZzz,
  note: paintNote,
  heart: paintHeart,
  question: paintQuestion,
  bulb: paintBulb,
};

/** Paints one Reaction mark onto a 512x512 Canvas 2D context in the unified five-layer recipe. */
export function paintReactionMark(id: ReactionMarkId, paint: MarkPaintContext): void {
  const { ctx } = paint;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  MARK_PAINTERS[id](paint);
  ctx.restore();
}
