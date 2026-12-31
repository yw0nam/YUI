/** Canvas-textured PlaneGeometry mesh for the held Quit pill on TOOL_PANELS_LAYER. */

import type { Mesh, MeshBasicMaterial } from "three";
import { type CanvasPlanePalette, createCanvasPlane } from "../tool-panels/canvas-plane";
import { PILL_HEIGHT_M, PILL_WIDTH_M } from "./presentation";

/** Canvas at exact 28:11 aspect: 896x352 px is about 3x the ~303x120 px on-screen pill at zoom 3 (0.28x0.11 m at ~360 px/m x 3). */
const CANVAS_WIDTH = 896;
const CANVAS_HEIGHT = 352;
const PILL_INSET_PX = 6;
const PILL_BORDER_PX = 10;
const PILL_FONT_SIZE_PX = 132;

export interface HeldPillArt {
  readonly mesh: Mesh;
  readonly material: MeshBasicMaterial;
  setLabel(next: string): void;
  dispose(): void;
}

function tracePillCapsule(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const r = height / 2;
  const cy = y + r;
  ctx.beginPath();
  ctx.arc(x + r, cy, r, Math.PI / 2, -Math.PI / 2, false);
  ctx.arc(x + width - r, cy, r, -Math.PI / 2, Math.PI / 2, false);
  ctx.closePath();
}

function paintPill(
  ctx: CanvasRenderingContext2D,
  label: string,
  palette: CanvasPlanePalette,
): void {
  const x = PILL_INSET_PX;
  const y = PILL_INSET_PX;
  const w = CANVAS_WIDTH - PILL_INSET_PX * 2;
  const h = CANVAS_HEIGHT - PILL_INSET_PX * 2;

  ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  tracePillCapsule(ctx, x, y, w, h);
  ctx.fillStyle = palette.bg;
  ctx.fill();

  const halfStroke = PILL_BORDER_PX / 2;
  tracePillCapsule(ctx, x + halfStroke, y + halfStroke, w - PILL_BORDER_PX, h - PILL_BORDER_PX);
  ctx.lineWidth = PILL_BORDER_PX;
  ctx.strokeStyle = palette.edge;
  ctx.stroke();

  if (label.length === 0) return;
  ctx.fillStyle = palette.danger;
  ctx.font = `600 ${PILL_FONT_SIZE_PX}px ${palette.font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2, w - h * 0.65);
}

/** Creates one canvas-backed PlaneGeometry mesh styled as the Character menu's danger pill. */
export function createHeldPillArt(): HeldPillArt {
  let label = "";
  const plane = createCanvasPlane({
    canvasPx: { width: CANVAS_WIDTH, height: CANVAS_HEIGHT },
    sizeM: { width: PILL_WIDTH_M, height: PILL_HEIGHT_M },
    paint: (ctx, palette) => paintPill(ctx, label, palette),
  });

  return {
    mesh: plane.mesh,
    material: plane.material,
    setLabel(next) {
      if (next === label) return;
      label = next;
      plane.redraw();
    },
    dispose() {
      plane.dispose();
    },
  };
}
