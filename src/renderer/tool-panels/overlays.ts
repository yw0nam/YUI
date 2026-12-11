/** Pure 2D canvas overlays for tool panels: card frame, marked outline, failed badge, and tap ripple. */

import { drawPanelIllustration, traceRoundedRect } from "./illustrations";
import type { ToolPanelPalette } from "./palette";
import type { ToolKind } from "./presentation";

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
  ctx.lineWidth = 8;
  traceRoundedRect(ctx, inset + 8, inset + 8, cardWidth - 16, cardHeight - 16, radius - 8);
  ctx.stroke();

  ctx.strokeStyle = palette.outerRim;
  ctx.lineWidth = 10;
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

/** Draws the dimmed scrim, danger rim, and centered cross badge for a failed kind. */
export function drawFailedOverlay(
  ctx: CanvasRenderingContext2D,
  metrics: PanelCanvasMetrics,
  palette: ToolPanelPalette,
): void {
  const { width, height, inset, radius } = metrics;
  const cardWidth = width - inset * 2;
  const cardHeight = height - inset * 2;

  ctx.save();
  traceRoundedRect(ctx, inset, inset, cardWidth, cardHeight, radius);
  ctx.clip();
  ctx.fillStyle = palette.failedScrim;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = palette.failedStroke;
  ctx.lineWidth = 12;
  traceRoundedRect(ctx, inset, inset, cardWidth, cardHeight, radius);
  ctx.stroke();
  ctx.restore();

  const centerX = width / 2;
  const centerY = height / 2;
  const badgeRadius = 64;
  const crossArm = 26;

  ctx.save();
  ctx.fillStyle = palette.failedBadgeBg;
  ctx.strokeStyle = palette.failedStroke;
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(centerX, centerY, badgeRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = palette.failedCross;
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(centerX - crossArm, centerY - crossArm);
  ctx.lineTo(centerX + crossArm, centerY + crossArm);
  ctx.moveTo(centerX + crossArm, centerY - crossArm);
  ctx.lineTo(centerX - crossArm, centerY + crossArm);
  ctx.stroke();
  ctx.restore();
}

/** Draws the expanding tap contact ripple centred at the fingertip's panel coordinates. */
export function drawTapRipple(
  ctx: CanvasRenderingContext2D,
  ripple: RippleState,
  palette: ToolPanelPalette,
): void {
  const progress = Math.min(1, ripple.ageS / ripple.durationS);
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
