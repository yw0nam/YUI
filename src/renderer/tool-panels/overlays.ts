/** Pure 2D canvas overlays for tool panels: card frame, marked outline, failed and done badges, and tap ripple. */

import { easeOut } from "./easing";
import { drawPanelIllustration, traceRoundedRect } from "./illustrations";
import type { ToolPanelPalette } from "./palette";
import type { ToolKind } from "./presentation";

const INNER_RIM_WIDTH = 8;
const OUTER_RIM_WIDTH = 10;
const FAILED_STROKE_WIDTH = 12;
const CENTER_BADGE_RADIUS = 92;
const BADGE_RING_WIDTH = 14;
/** Centers the inner rim just inside the outer rim with 1 px overlap so no anti-aliasing seam opens. */
const INNER_RIM_INSET = OUTER_RIM_WIDTH / 2 + INNER_RIM_WIDTH / 2 - 1;

export interface PanelCanvasMetrics {
  readonly width: number;
  readonly height: number;
  readonly inset: number;
  readonly radius: number;
}

export interface RippleState {
  readonly centerX: number;
  readonly centerY: number;
  readonly ageS: number;
  readonly durationS: number;
}

/** Paints the base card shadow, clipped illustration, and double edge rim for `kind`. */
export function drawPanelBaseCard(
  ctx: CanvasRenderingContext2D,
  kind: ToolKind,
  metrics: PanelCanvasMetrics,
  palette: ToolPanelPalette,
): void {
  const { width, height, inset, radius } = metrics;
  const cardWidth = width - inset * 2;
  const cardHeight = height - inset * 2;
  ctx.clearRect(0, 0, width, height);

  ctx.save();
  ctx.shadowColor = palette.shadow;
  ctx.shadowBlur = 24;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 9;
  ctx.fillStyle = palette.ink;
  traceRoundedRect(ctx, inset, inset, cardWidth, cardHeight, radius);
  ctx.fill();
  ctx.restore();

  ctx.save();
  traceRoundedRect(ctx, inset, inset, cardWidth, cardHeight, radius);
  ctx.clip();
  ctx.translate(inset, inset);
  ctx.scale(cardWidth / width, cardHeight / height);
  drawPanelIllustration(ctx, kind, width, height, palette);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = palette.innerRim;
  ctx.lineWidth = INNER_RIM_WIDTH;
  traceRoundedRect(
    ctx,
    inset + INNER_RIM_INSET,
    inset + INNER_RIM_INSET,
    cardWidth - INNER_RIM_INSET * 2,
    cardHeight - INNER_RIM_INSET * 2,
    radius - INNER_RIM_INSET,
  );
  ctx.stroke();

  ctx.strokeStyle = palette.outerRim;
  ctx.lineWidth = OUTER_RIM_WIDTH;
  traceRoundedRect(ctx, inset, inset, cardWidth, cardHeight, radius);
  ctx.stroke();
  ctx.restore();
}

/** Draws the steady reduced-motion active outline around a non-failed card. */
export function drawMarkedOverlay(
  ctx: CanvasRenderingContext2D,
  metrics: PanelCanvasMetrics,
  palette: ToolPanelPalette,
): void {
  const { width, height, inset, radius } = metrics;
  ctx.save();
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 10;
  traceRoundedRect(
    ctx,
    inset - 2,
    inset - 2,
    width - inset * 2 + 4,
    height - inset * 2 + 4,
    radius + 2,
  );
  ctx.stroke();
  ctx.restore();
}

/** Draws the dimmed scrim, danger rim, and centered cross badge for a failed kind at `alpha`. */
export function drawFailedOverlay(
  ctx: CanvasRenderingContext2D,
  metrics: PanelCanvasMetrics,
  palette: ToolPanelPalette,
  alpha: number,
): void {
  if (alpha <= 0) return;
  const { width, height, inset, radius } = metrics;
  const cardWidth = width - inset * 2;
  const cardHeight = height - inset * 2;

  ctx.save();
  ctx.globalAlpha *= alpha;

  ctx.save();
  traceRoundedRect(ctx, inset, inset, cardWidth, cardHeight, radius);
  ctx.clip();
  ctx.fillStyle = palette.failedScrim;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = palette.failedStroke;
  ctx.lineWidth = FAILED_STROKE_WIDTH;
  traceRoundedRect(ctx, inset, inset, cardWidth, cardHeight, radius);
  ctx.stroke();
  ctx.restore();

  const centerX = width / 2;
  const centerY = height / 2;
  const crossArm = 36;

  ctx.save();
  ctx.fillStyle = palette.failedBadgeBg;
  ctx.strokeStyle = palette.failedStroke;
  ctx.lineWidth = BADGE_RING_WIDTH;
  ctx.beginPath();
  ctx.arc(centerX, centerY, CENTER_BADGE_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = palette.failedCross;
  ctx.lineWidth = 14;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(centerX - crossArm, centerY - crossArm);
  ctx.lineTo(centerX + crossArm, centerY + crossArm);
  ctx.moveTo(centerX + crossArm, centerY - crossArm);
  ctx.lineTo(centerX - crossArm, centerY + crossArm);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

/** Draws the centered check badge for a finished call at `alpha`; no scrim, so the card stays lit. */
export function drawDoneOverlay(
  ctx: CanvasRenderingContext2D,
  metrics: PanelCanvasMetrics,
  palette: ToolPanelPalette,
  alpha: number,
): void {
  if (alpha <= 0) return;
  const centerX = metrics.width / 2;
  const centerY = metrics.height / 2;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = palette.doneBadgeBg;
  ctx.strokeStyle = palette.ok;
  ctx.lineWidth = BADGE_RING_WIDTH;
  ctx.beginPath();
  ctx.arc(centerX, centerY, CENTER_BADGE_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.lineWidth = 15;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(centerX - 35, centerY + 3);
  ctx.lineTo(centerX - 9, centerY + 29);
  ctx.lineTo(centerX + 38, centerY - 26);
  ctx.stroke();
  ctx.restore();
}

/** Draws the expanding tap contact ripple centred at the fingertip's panel coordinates. */
export function drawTapRipple(
  ctx: CanvasRenderingContext2D,
  ripple: RippleState,
  palette: ToolPanelPalette,
): void {
  const progress = easeOut(Math.min(1, ripple.ageS / ripple.durationS));
  const ringRadius = 14 + 88 * progress;
  ctx.save();

  ctx.globalAlpha = (1 - progress * 0.7) * 0.95;
  ctx.fillStyle = palette.rippleCore;
  ctx.beginPath();
  ctx.arc(ripple.centerX, ripple.centerY, 10 * (1 - 0.4 * progress), 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = (1 - progress) * 0.95;
  ctx.strokeStyle = palette.rippleInner;
  ctx.lineWidth = 8 - 4.5 * progress;
  ctx.beginPath();
  ctx.arc(ripple.centerX, ripple.centerY, ringRadius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalAlpha = (1 - progress) * 0.55;
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(ripple.centerX, ripple.centerY, ringRadius * 1.38, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}
