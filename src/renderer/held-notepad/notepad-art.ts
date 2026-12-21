/** Canvas-textured PlaneGeometry mesh for the held Notepad on TOOL_PANELS_LAYER. */

import * as THREE from "three";
import { PANEL_RENDER_ORDER } from "../tool-panels/panel-art";
import { TOOL_PANELS_LAYER } from "../tool-panels/presentation";
import { createDocumentThemeSource } from "../tool-panels/theme";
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

interface NotepadPalette {
  paper: string;
  edge: string;
  scribble: string;
}

const DAWN_FALLBACK: NotepadPalette = {
  paper: "oklch(0.975 0.006 85)",
  edge: "oklch(0.35 0.03 60 / 0.14)",
  scribble: "oklch(0.27 0.02 60)",
};

const HEARTH_FALLBACK: NotepadPalette = {
  paper: "oklch(0.16 0.014 70)",
  edge: "oklch(0.97 0.01 80 / 0.1)",
  scribble: "oklch(0.95 0.012 80)",
};

export interface HeldNotepadArt {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  dispose(): void;
}

function readNotepadPalette(root: HTMLElement): NotepadPalette {
  const fallback = root.dataset.theme === "hearth" ? HEARTH_FALLBACK : DAWN_FALLBACK;
  const style = getComputedStyle(root);
  const token = (name: string, def: string): string => style.getPropertyValue(name).trim() || def;
  return {
    paper: token("--yui-panel-bg", fallback.paper),
    edge: token("--yui-edge", fallback.edge),
    scribble: token("--yui-text", fallback.scribble),
  };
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

function paintNotepad(ctx: CanvasRenderingContext2D, palette: NotepadPalette): void {
  const x = SHEET_INSET_PX;
  const y = SHEET_INSET_PX;
  const w = CANVAS_WIDTH - SHEET_INSET_PX * 2;
  const h = CANVAS_HEIGHT - SHEET_INSET_PX * 2;

  ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  ctx.beginPath();
  ctx.roundRect(x, y, w, h, SHEET_RADIUS_PX);
  ctx.fillStyle = palette.paper;
  ctx.fill();

  ctx.beginPath();
  ctx.roundRect(x, y, w, BINDING_HEIGHT_PX, [SHEET_RADIUS_PX, SHEET_RADIUS_PX, 0, 0]);
  ctx.fillStyle = palette.edge;
  ctx.fill();
  const holeSpacing = w / (BINDING_HOLE_COUNT + 1);
  ctx.fillStyle = palette.paper;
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

  ctx.strokeStyle = palette.scribble;
  ctx.lineWidth = SCRIBBLE_LINE_WIDTH_PX;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  SCRIBBLE_ROWS.forEach((row, index) => {
    for (const [startX, endX] of row.strokes) traceScribble(ctx, row.y, startX, endX, index);
  });
}

/** Creates one canvas-backed PlaneGeometry mesh showing the held Notepad's paper art. */
export function createHeldNotepadArt(): HeldNotepadArt {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext("2d");

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const geometry = new THREE.PlaneGeometry(NOTEPAD_WIDTH_M, NOTEPAD_HEIGHT_M);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 0,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.layers.set(TOOL_PANELS_LAYER);
  mesh.renderOrder = PANEL_RENDER_ORDER;
  mesh.visible = false;

  function redraw(): void {
    if (!ctx) return;
    paintNotepad(ctx, readNotepadPalette(document.documentElement));
    texture.needsUpdate = true;
  }

  const stopThemeWatch = createDocumentThemeSource().watch(redraw);
  redraw();

  return {
    mesh,
    material,
    dispose() {
      stopThemeWatch();
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
