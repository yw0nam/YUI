/** Canvas-textured PlaneGeometry mesh for the held Notepad on TOOL_PANELS_LAYER. */

import type { Mesh, MeshBasicMaterial } from "three";
import { type CanvasPlanePalette, createCanvasPlane } from "../tool-panels/canvas-plane";
import { NOTEPAD_HEIGHT_M, NOTEPAD_WIDTH_M } from "./presentation";

/** Canvas at exact 11:14 aspect: 704x896 px is about 3x the ~238x302 px pad at zoom 3. */
const CANVAS_WIDTH = 704;
const CANVAS_HEIGHT = 896;
const SHEET_INSET_PX = 10;
const SHEET_RADIUS_PX = 26;
const SHEET_BORDER_PX = 4;
const BINDING_HEIGHT_PX = 104;
const BINDING_HOLE_COUNT = 7;
const BINDING_HOLE_RADIUS_PX = 10;
const BINDING_HOLE_Y_PX = 44;
const SCRIBBLE_LINE_WIDTH_PX = 6;
const SCRIBBLE_STEP_PX = 28;
const SCRIBBLE_WAVES_PX = [20, -12, 24, 8, -16, 20, -8, 14] as const;

/** Fixed handwriting rows: each stroke's x bounds on its row, with no letters and no randomness. */
const SCRIBBLE_ROWS: ReadonlyArray<{
  y: number;
  strokes: ReadonlyArray<readonly [number, number]>;
}> = [
  { y: 252, strokes: [[84, 372]] },
  { y: 322, strokes: [[84, 612]] },
  {
    y: 392,
    strokes: [
      [84, 548],
      [586, 620],
    ],
  },
  { y: 462, strokes: [[84, 616]] },
  {
    y: 532,
    strokes: [
      [84, 426],
      [466, 612],
    ],
  },
  { y: 602, strokes: [[84, 612]] },
  { y: 672, strokes: [[84, 340]] },
];

export interface HeldNotepadArt {
  readonly mesh: Mesh;
  readonly material: MeshBasicMaterial;
  dispose(): void;
}

function traceScribble(
  ctx: CanvasRenderingContext2D,
  y: number,
  startX: number,
  endX: number,
  row: number,
): void {
  ctx.beginPath();
  ctx.moveTo(startX, y);
  let x = startX;
  let index = row * 3;
  while (x < endX) {
    const nextX = Math.min(x + SCRIBBLE_STEP_PX, endX);
    const lift = SCRIBBLE_WAVES_PX[index % SCRIBBLE_WAVES_PX.length]!;
    ctx.quadraticCurveTo((x + nextX) / 2, y - lift, nextX, y);
    x = nextX;
    index++;
  }
  ctx.stroke();
}

function paintNotepad(ctx: CanvasRenderingContext2D, palette: CanvasPlanePalette): void {
  const x = SHEET_INSET_PX;
  const y = SHEET_INSET_PX;
  const w = CANVAS_WIDTH - SHEET_INSET_PX * 2;
  const h = CANVAS_HEIGHT - SHEET_INSET_PX * 2;

  ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  ctx.beginPath();
  ctx.roundRect(x, y, w, h, SHEET_RADIUS_PX);
  ctx.fillStyle = palette.bg;
  ctx.fill();

  ctx.beginPath();
  ctx.roundRect(x, y, w, BINDING_HEIGHT_PX, [SHEET_RADIUS_PX, SHEET_RADIUS_PX, 0, 0]);
  ctx.fillStyle = palette.edge;
  ctx.fill();
  const holeSpacing = w / (BINDING_HOLE_COUNT + 1);
  ctx.fillStyle = palette.bg;
  for (let i = 1; i <= BINDING_HOLE_COUNT; i++) {
    ctx.beginPath();
    ctx.arc(x + holeSpacing * i, y + BINDING_HOLE_Y_PX, BINDING_HOLE_RADIUS_PX, 0, Math.PI * 2);
    ctx.fill();
  }

  const halfBorder = SHEET_BORDER_PX / 2;
  ctx.beginPath();
  ctx.roundRect(
    x + halfBorder,
    y + halfBorder,
    w - SHEET_BORDER_PX,
    h - SHEET_BORDER_PX,
    SHEET_RADIUS_PX - halfBorder,
  );
  ctx.lineWidth = SHEET_BORDER_PX;
  ctx.strokeStyle = palette.edge;
  ctx.stroke();

  ctx.strokeStyle = palette.text;
  ctx.lineWidth = SCRIBBLE_LINE_WIDTH_PX;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  SCRIBBLE_ROWS.forEach((row, index) => {
    for (const [startX, endX] of row.strokes) traceScribble(ctx, row.y, startX, endX, index);
  });
}

/** Creates one canvas-backed PlaneGeometry mesh showing the held Notepad's paper art. */
export function createHeldNotepadArt(): HeldNotepadArt {
  const plane = createCanvasPlane({
    canvasPx: { width: CANVAS_WIDTH, height: CANVAS_HEIGHT },
    sizeM: { width: NOTEPAD_WIDTH_M, height: NOTEPAD_HEIGHT_M },
    paint: paintNotepad,
  });
  plane.redraw();

  return {
    mesh: plane.mesh,
    material: plane.material,
    dispose() {
      plane.dispose();
    },
  };
}
