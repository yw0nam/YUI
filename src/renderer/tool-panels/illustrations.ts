/** Pure 2D canvas illustrations for the web, terminal, and files tool panels. */

import type { ToolPanelPalette } from "./palette";
import type { ToolKind } from "./presentation";

/** Draws a closed rounded-rectangle path on the 2D context. */
export function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

function drawBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  color: string,
  radius = 4,
): void {
  ctx.fillStyle = color;
  if (radius > 0) {
    traceRoundedRect(ctx, x, y, width, height, Math.min(radius, height / 2, width / 2));
    ctx.fill();
  } else {
    ctx.fillRect(x, y, width, height);
  }
}

function drawWebIllustration(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: ToolPanelPalette,
): void {
  drawBar(ctx, 0, 0, width, height, palette.webCanvas, 0);
  drawBar(ctx, 0, 0, width, 62, palette.webTabBar, 0);

  ctx.fillStyle = palette.webPaper;
  traceRoundedRect(ctx, 24, 14, 214, 52, 12);
  ctx.fill();
  ctx.fillStyle = palette.accent;
  ctx.beginPath();
  ctx.arc(52, 38, 10, 0, Math.PI * 2);
  ctx.fill();
  drawBar(ctx, 74, 31, 134, 14, palette.webHeadingInk, 6);

  drawBar(ctx, 254, 20, 176, 36, palette.webTabInactive, 9);
  drawBar(ctx, 276, 32, 110, 12, palette.webTabInactiveText, 5);

  drawBar(ctx, 0, 62, width, 66, palette.webPaper, 0);
  drawBar(ctx, 0, 126, width, 4, palette.webDivider, 0);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = palette.webNavDot;
    ctx.beginPath();
    ctx.arc(36 + i * 32, 95, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  drawBar(ctx, 138, 74, width - 166, 42, palette.webAddressPill, 21);
  ctx.strokeStyle = palette.webAddressStroke;
  ctx.lineWidth = 3;
  traceRoundedRect(ctx, 138, 74, width - 166, 42, 21);
  ctx.stroke();

  ctx.fillStyle = palette.ok;
  ctx.beginPath();
  ctx.arc(166, 95, 9, 0, Math.PI * 2);
  ctx.fill();
  drawBar(ctx, 190, 88, 250, 14, palette.webHeadingInk, 6);
  drawBar(ctx, 456, 88, 112, 14, palette.webSubInk, 6);

  const heroGradient = ctx.createLinearGradient(28, 148, width - 28, 290);
  heroGradient.addColorStop(0, palette.webHeroStart);
  heroGradient.addColorStop(1, palette.webHeroEnd);
  traceRoundedRect(ctx, 28, 148, width - 56, 142, 14);
  ctx.fillStyle = heroGradient;
  ctx.fill();

  drawBar(ctx, 56, 174, 310, 22, palette.webHeroTitle, 7);
  drawBar(ctx, 56, 208, 236, 14, palette.webHeroSub, 5);
  drawBar(ctx, 56, 238, 142, 30, palette.accent, 15);
  drawBar(ctx, 502, 168, 208, 102, palette.webHeroPreviewOuter, 10);
  drawBar(ctx, 522, 186, 168, 66, palette.webHeroPreviewInner, 7);

  for (let i = 0; i < 3; i++) {
    const cardX = 28 + i * 244;
    const cardWidth = 224;
    drawBar(ctx, cardX, 310, cardWidth, 146, palette.webCardBg, 12);
    ctx.strokeStyle = palette.webCardBorder;
    ctx.lineWidth = 3;
    traceRoundedRect(ctx, cardX, 310, cardWidth, 146, 12);
    ctx.stroke();
    drawBar(ctx, cardX + 14, 324, cardWidth - 28, 64, palette.webCardTops[i]!, 8);
    drawBar(ctx, cardX + 14, 402, 146, 14, palette.webHeadingInk, 5);
    drawBar(ctx, cardX + 14, 426, 180, 11, palette.webNavDot, 4);
  }
}

function drawTerminalIllustration(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: ToolPanelPalette,
): void {
  drawBar(ctx, 0, 0, width, height, palette.termBody, 0);
  drawBar(ctx, 0, 0, width, 56, palette.termTitleBar, 0);
  drawBar(ctx, 0, 54, width, 3, palette.termDivider, 0);

  const controlDots = [palette.termDotClose, palette.accent, palette.ok];
  controlDots.forEach((dotColor, i) => {
    ctx.fillStyle = dotColor;
    ctx.beginPath();
    ctx.arc(34 + i * 28, 28, 8.5, 0, Math.PI * 2);
    ctx.fill();
  });
  drawBar(ctx, 290, 20, 188, 16, palette.termDivider, 8);

  const drawPromptLine = (y: number, commandWidth: number, argWidth: number): void => {
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(36, y);
    ctx.lineTo(62, y + 18);
    ctx.lineTo(36, y + 36);
    ctx.stroke();
    drawBar(ctx, 84, y + 7, commandWidth, 22, palette.termCommand, 6);
    if (argWidth > 0) drawBar(ctx, 84 + commandWidth + 18, y + 7, argWidth, 22, palette.termArg, 6);
  };

  drawPromptLine(84, 170, 230);
  drawBar(ctx, 78, 144, 240, 18, palette.ok, 5);
  drawBar(ctx, 336, 144, 290, 18, palette.termOutputDim, 5);
  drawBar(ctx, 78, 178, 420, 18, palette.termOutputMid, 5);
  drawBar(ctx, 514, 178, 140, 18, palette.accent, 5);

  drawPromptLine(232, 210, 170);
  drawBar(ctx, 78, 292, 92, 18, palette.ok, 5);
  drawBar(ctx, 188, 292, 390, 18, palette.termOutputBright, 5);
  drawBar(ctx, 78, 326, 92, 18, palette.danger, 5);
  drawBar(ctx, 188, 326, 280, 18, palette.termOutputMuted, 5);

  drawPromptLine(384, 190, 0);
  drawBar(ctx, 294, 380, 28, 42, palette.accent, 4);
}

function drawFilesIllustration(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: ToolPanelPalette,
): void {
  drawBar(ctx, 0, 0, width, height, palette.filesBody, 0);
  drawBar(ctx, 0, 0, width, 58, palette.filesToolbar, 0);
  drawBar(ctx, 0, 56, width, 3, palette.filesDivider, 0);

  drawBar(ctx, 30, 15, 480, 28, palette.filesSidebar, 9);
  drawBar(ctx, 48, 23, 96, 12, palette.filesTextDim, 5);
  drawBar(ctx, 162, 23, 126, 12, palette.filesTextMid, 5);
  drawBar(ctx, 306, 23, 146, 12, palette.accent, 5);

  drawBar(ctx, 0, 59, 192, height - 59, palette.filesSidebar, 0);
  drawBar(ctx, 190, 59, 3, height - 59, palette.filesSidebarDivider, 0);
  for (let i = 0; i < 5; i++) {
    const rowY = 84 + i * 74;
    if (i === 0) drawBar(ctx, 14, rowY - 10, 162, 52, palette.filesSidebarActive, 10);
    drawBar(ctx, 28, rowY + 4, 28, 24, i === 0 ? palette.accent : palette.termOutputDim, 5);
    drawBar(
      ctx,
      70,
      rowY + 9,
      92 - (i % 2) * 18,
      14,
      i === 0 ? palette.filesTextBright : palette.filesTextDim,
      5,
    );
  }

  const drawFolder = (x: number, y: number, labelWidth: number): void => {
    drawBar(ctx, x, y, 92, 32, palette.filesFolderTab, 8);
    const bodyGradient = ctx.createLinearGradient(x, y + 20, x, y + 132);
    bodyGradient.addColorStop(0, palette.filesFolderTop);
    bodyGradient.addColorStop(1, palette.filesFolderBottom);
    traceRoundedRect(ctx, x, y + 20, 212, 114, 14);
    ctx.fillStyle = bodyGradient;
    ctx.fill();
    ctx.strokeStyle = palette.filesFolderStroke;
    ctx.lineWidth = 4;
    traceRoundedRect(ctx, x, y + 20, 212, 114, 14);
    ctx.stroke();
    drawBar(ctx, x + 16, y + 34, 180, 10, palette.filesFolderHighlight, 4);
    drawBar(ctx, x + (212 - labelWidth) / 2, y + 148, labelWidth, 14, palette.filesTextMid, 6);
  };

  drawFolder(234, 86, 132);
  drawFolder(494, 86, 152);
  drawFolder(234, 278, 144);
  drawFolder(494, 278, 118);
}

const DRAW_BY_KIND: Record<
  ToolKind,
  (ctx: CanvasRenderingContext2D, width: number, height: number, palette: ToolPanelPalette) => void
> = {
  web: drawWebIllustration,
  terminal: drawTerminalIllustration,
  files: drawFilesIllustration,
};

/** Draws the stylized panel content for `kind` into a canvas of size `width` by `height`. */
export function drawPanelIllustration(
  ctx: CanvasRenderingContext2D,
  kind: ToolKind,
  width: number,
  height: number,
  palette: ToolPanelPalette,
): void {
  DRAW_BY_KIND[kind](ctx, width, height, palette);
}
