/** Canvas 2D painter for the Mouth tape's crossed strips on a 256x256 canvas. */

const CANVAS_SIZE = 256;
/** Width of the X's box in mocks/character-window/mouth-tape.html (variant 3 at mouth size) drawing units. */
const X_BOX_WIDTH = 22.8;
/** Margin left clear on each side of the canvas. */
const MARGIN_RATIO = 0.06;
const STRIP_HALF_LENGTH = 11.2;
const STRIP_HALF_THICKNESS = 3.45;
const STRIP_RADIUS = 2.1;
const STRIP_ANGLE_RAD = (31 * Math.PI) / 180;
const OUTLINE_WIDTH = 1.75;
const HIGHLIGHT_WIDTH = 0.95;
const HIGHLIGHT_INSET = 2.6;
/** Highlight height above the strip's centre line, as a fraction of its half thickness. */
const HIGHLIGHT_RISE = 0.42;
const TAPE_FILL = "#fdfbf5";
const TAPE_OUTLINE = "#2b211b";
const TAPE_HIGHLIGHT = "#fffdf8";

function paintStrip(ctx: CanvasRenderingContext2D, angleRad: number): void {
  ctx.save();
  ctx.rotate(angleRad);
  ctx.beginPath();
  ctx.roundRect(
    -STRIP_HALF_LENGTH,
    -STRIP_HALF_THICKNESS,
    STRIP_HALF_LENGTH * 2,
    STRIP_HALF_THICKNESS * 2,
    STRIP_RADIUS,
  );
  ctx.fillStyle = TAPE_FILL;
  ctx.fill();
  ctx.lineWidth = OUTLINE_WIDTH;
  ctx.strokeStyle = TAPE_OUTLINE;
  ctx.lineJoin = "round";
  ctx.stroke();
  const highlightY = -STRIP_HALF_THICKNESS * HIGHLIGHT_RISE;
  ctx.beginPath();
  ctx.moveTo(-STRIP_HALF_LENGTH + HIGHLIGHT_INSET, highlightY);
  ctx.lineTo(STRIP_HALF_LENGTH - HIGHLIGHT_INSET, highlightY);
  ctx.lineWidth = HIGHLIGHT_WIDTH;
  ctx.strokeStyle = TAPE_HIGHLIGHT;
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.restore();
}

/** Paints the two crossed tape strips centered on a transparent 256x256 canvas. */
function paintTapeArt(ctx: CanvasRenderingContext2D): void {
  ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  const scale = (CANVAS_SIZE * (1 - MARGIN_RATIO * 2)) / X_BOX_WIDTH;
  ctx.save();
  ctx.translate(CANVAS_SIZE / 2, CANVAS_SIZE / 2);
  ctx.scale(scale, scale);
  paintStrip(ctx, -STRIP_ANGLE_RAD);
  paintStrip(ctx, STRIP_ANGLE_RAD);
  ctx.restore();
}

/** Creates the transparent 256x256 canvas with the Mouth tape's X drawn once. */
export function createTapeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_SIZE;
  canvas.height = CANVAS_SIZE;
  const ctx = canvas.getContext("2d");
  if (ctx) paintTapeArt(ctx);
  return canvas;
}
