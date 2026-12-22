/** Canvas-textured PlaneGeometry mesh for the held Notepad on TOOL_PANELS_LAYER. */

import type { Mesh, MeshBasicMaterial } from "three";
import {
  createCanvasPlane,
  readThemeTokens,
  type ThemeTokenSpec,
} from "../tool-panels/canvas-plane";
import { NOTEPAD_HEIGHT_M, NOTEPAD_WIDTH_M } from "./presentation";

/** Canvas at exact 11:14 aspect: 704x896 px stays crisp from 58x74 px at 1x up to zoom 3. */
const CANVAS_WIDTH = 704;
const CANVAS_HEIGHT = 896;
/** Left gutter holds the wire rings outside the sheet edge without clipping. */
const SHEET_LEFT_PX = 42;
const SHEET_INSET_PX = 10;
const SHEET_RADIUS_PX = 42;
const SHEET_BORDER_PX = 14;
const MARGIN_OFFSET_PX = 118;
const MARGIN_CAP_PX = 34;
const MARGIN_WIDTH_PX = 11;
const RULE_LEFT_OFFSET_PX = 146;
const RULE_RIGHT_INSET_PX = 68;
const RULE_WIDTH_PX = 10;
const RULE_ROWS = [0.28, 0.43, 0.58, 0.73, 0.87] as const;
const RING_COUNT = 5;
const RING_TOP_FRAC = 12 / 74;
const RING_BOTTOM_FRAC = 62 / 74;
const HOLE_OFFSET_PX = 60;
const HOLE_RADIUS_PX = 16;
const HOLE_BORDER_PX = 8;
const RING_STROKE_PX = 15;
const RING_OUTER_CTRL_X_PX = 12;
const RING_HOOK_DY_PX = 14;
const RING_CTRL_DY_PX = 27;
const SCRIBBLE_WIDTH_PX = 16;
const SCRIBBLE_ALPHA = 0.74;
const SCRIBBLE_LEFT_PAD_PX = 16;

interface ScribbleRow {
  readonly yFrac: number;
  /** First wave: [cpxFrac, cpyPx, dxFrac, dyPx]; each continuation reflects the previous control point. */
  readonly first: readonly [number, number, number, number];
  readonly rest: ReadonlyArray<readonly [number, number]>;
}

/** Fixed loose script lines of plainly uneven length (scribble 1): no letters, no glyphs, no randomness. */
const SCRIBBLE_LINES: readonly ScribbleRow[] = [
  {
    yFrac: 0.25,
    first: [0.15, -26, 0.3, 0],
    rest: [
      [0.3, -7],
      [0.28, 5],
    ],
  },
  {
    yFrac: 0.4,
    first: [0.15, 22, 0.3, -6],
    rest: [[0.28, 7]],
  },
  {
    yFrac: 0.55,
    first: [0.14, -22, 0.28, 5],
    rest: [
      [0.34, -8],
      [0.32, 4],
    ],
  },
  {
    yFrac: 0.7,
    first: [0.13, 18, 0.26, -5],
    rest: [
      [0.24, 6],
      [0.18, -5],
    ],
  },
  {
    yFrac: 0.84,
    first: [0.11, -17, 0.22, 4],
    rest: [[0.16, -5]],
  },
];

type PaperPaletteKey = "paper" | "edge" | "rule" | "margin" | "ring" | "hole";

const PAPER_TOKENS: ThemeTokenSpec<PaperPaletteKey> = {
  paper: {
    token: "--yui-paper",
    dawn: "oklch(0.985 0.013 84)",
    hearth: "oklch(0.43 0.035 70)",
  },
  edge: {
    token: "--yui-paper-edge",
    dawn: "oklch(0.42 0.032 64 / 0.34)",
    hearth: "oklch(0.2 0.02 70 / 0.45)",
  },
  rule: {
    token: "--yui-paper-rule",
    dawn: "oklch(0.5 0.03 68 / 0.18)",
    hearth: "oklch(0.92 0.03 75 / 0.16)",
  },
  margin: {
    token: "--yui-paper-margin",
    dawn: "oklch(0.58 0.1 34 / 0.3)",
    hearth: "oklch(0.78 0.11 32 / 0.42)",
  },
  ring: {
    token: "--yui-paper-ring",
    dawn: "oklch(0.38 0.025 60)",
    hearth: "oklch(0.842 0.027 75)",
  },
  hole: {
    token: "--yui-paper-hole",
    dawn: "oklch(0.84 0.018 78)",
    hearth: "oklch(0.27 0.016 67)",
  },
};

type PaperPalette = Record<PaperPaletteKey, string>;

export interface HeldNotepadArt {
  readonly mesh: Mesh;
  readonly material: MeshBasicMaterial;
  dispose(): void;
}

function traceSmoothWaves(
  ctx: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  lineW: number,
  row: ScribbleRow,
): void {
  const [cpxFrac, cpyPx, dxFrac, dyPx] = row.first;
  let x = startX;
  let y = startY;
  let cpx = x + lineW * cpxFrac;
  let cpy = y + cpyPx;
  let nx = x + lineW * dxFrac;
  let ny = y + dyPx;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(cpx, cpy, nx, ny);
  x = nx;
  y = ny;
  for (const [stepFrac, stepDy] of row.rest) {
    cpx = 2 * x - cpx;
    cpy = 2 * y - cpy;
    nx = x + lineW * stepFrac;
    ny = y + stepDy;
    ctx.quadraticCurveTo(cpx, cpy, nx, ny);
    x = nx;
    y = ny;
  }
  ctx.stroke();
}

function paintNotepad(ctx: CanvasRenderingContext2D, palette: PaperPalette): void {
  const x = SHEET_LEFT_PX;
  const y = SHEET_INSET_PX;
  const w = CANVAS_WIDTH - SHEET_LEFT_PX - SHEET_INSET_PX;
  const h = CANVAS_HEIGHT - SHEET_INSET_PX * 2;

  ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  ctx.beginPath();
  ctx.roundRect(x, y, w, h, SHEET_RADIUS_PX);
  ctx.fillStyle = palette.paper;
  ctx.fill();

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

  const ruleLeft = x + RULE_LEFT_OFFSET_PX;
  const ruleRight = x + w - RULE_RIGHT_INSET_PX;
  const lineW = ruleRight - ruleLeft;
  ctx.strokeStyle = palette.rule;
  ctx.lineWidth = RULE_WIDTH_PX;
  ctx.lineCap = "butt";
  for (const frac of RULE_ROWS) {
    const ry = y + h * frac;
    ctx.beginPath();
    ctx.moveTo(ruleLeft, ry);
    ctx.lineTo(ruleRight, ry);
    ctx.stroke();
  }

  ctx.strokeStyle = palette.margin;
  ctx.lineWidth = MARGIN_WIDTH_PX;
  ctx.beginPath();
  ctx.moveTo(x + MARGIN_OFFSET_PX, y + MARGIN_CAP_PX);
  ctx.lineTo(x + MARGIN_OFFSET_PX, y + h - MARGIN_CAP_PX);
  ctx.stroke();

  const holeX = x + HOLE_OFFSET_PX;
  const topY = y + h * RING_TOP_FRAC;
  const stepY = (h * (RING_BOTTOM_FRAC - RING_TOP_FRAC)) / (RING_COUNT - 1);
  for (let i = 0; i < RING_COUNT; i++) {
    const cy = topY + i * stepY;
    ctx.beginPath();
    ctx.arc(holeX, cy, HOLE_RADIUS_PX, 0, Math.PI * 2);
    ctx.fillStyle = palette.hole;
    ctx.fill();
    ctx.lineWidth = HOLE_BORDER_PX;
    ctx.strokeStyle = palette.edge;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(holeX, cy - RING_HOOK_DY_PX);
    ctx.bezierCurveTo(
      RING_OUTER_CTRL_X_PX,
      cy - RING_CTRL_DY_PX,
      RING_OUTER_CTRL_X_PX,
      cy + RING_CTRL_DY_PX,
      holeX,
      cy + RING_HOOK_DY_PX,
    );
    ctx.strokeStyle = palette.ring;
    ctx.lineWidth = RING_STROKE_PX;
    ctx.lineCap = "round";
    ctx.stroke();
  }

  ctx.save();
  ctx.globalAlpha = SCRIBBLE_ALPHA;
  ctx.strokeStyle = palette.ring;
  ctx.lineWidth = SCRIBBLE_WIDTH_PX;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const scribbleStartX = ruleLeft + SCRIBBLE_LEFT_PAD_PX;
  for (const row of SCRIBBLE_LINES) {
    traceSmoothWaves(ctx, scribbleStartX, y + h * row.yFrac, lineW, row);
  }
  ctx.restore();
}

/** Creates one canvas-backed PlaneGeometry mesh showing the held Notepad's look-A paper art. */
export function createHeldNotepadArt(): HeldNotepadArt {
  const plane = createCanvasPlane({
    canvasPx: { width: CANVAS_WIDTH, height: CANVAS_HEIGHT },
    sizeM: { width: NOTEPAD_WIDTH_M, height: NOTEPAD_HEIGHT_M },
    paint: (ctx) => paintNotepad(ctx, readThemeTokens(document.documentElement, PAPER_TOKENS)),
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
