/** Canvas-textured PlaneGeometry mesh for the held Quit pill on TOOL_PANELS_LAYER. */

import * as THREE from "three";
import { PANEL_RENDER_ORDER } from "../tool-panels/panel-art";
import { TOOL_PANELS_LAYER } from "../tool-panels/presentation";
import { createDocumentThemeSource } from "../tool-panels/theme";
import { PILL_HEIGHT_M, PILL_WIDTH_M } from "./presentation";

/** Canvas at exact 28:11 aspect: 896x352 px is about 3x the ~303x120 px on-screen pill at zoom 3 (0.28x0.11 m at ~360 px/m x 3). */
const CANVAS_WIDTH = 896;
const CANVAS_HEIGHT = 352;
const PILL_INSET_PX = 6;
const PILL_BORDER_PX = 10;
const PILL_FONT_SIZE_PX = 132;
const FALLBACK_FONT = '"Pretendard JP Variable", system-ui, -apple-system, "Segoe UI", sans-serif';

interface PillPalette {
  bg: string;
  edge: string;
  danger: string;
  font: string;
}

const DAWN_FALLBACK: PillPalette = {
  bg: "oklch(0.975 0.006 85)",
  edge: "oklch(0.35 0.03 60 / 0.14)",
  danger: "oklch(0.45 0.13 35)",
  font: FALLBACK_FONT,
};

const HEARTH_FALLBACK: PillPalette = {
  bg: "oklch(0.16 0.014 70)",
  edge: "oklch(0.97 0.01 80 / 0.1)",
  danger: "oklch(0.77 0.11 35)",
  font: FALLBACK_FONT,
};

export interface HeldPillArt {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  setLabel(next: string): void;
  dispose(): void;
}

function readPillPalette(root: HTMLElement): PillPalette {
  const fallback = root.dataset.theme === "hearth" ? HEARTH_FALLBACK : DAWN_FALLBACK;
  const style = getComputedStyle(root);
  const token = (name: string, def: string): string => style.getPropertyValue(name).trim() || def;
  return {
    bg: token("--yui-panel-bg", fallback.bg),
    edge: token("--yui-edge", fallback.edge),
    danger: token("--yui-danger", fallback.danger),
    font: token("--yui-font", fallback.font),
  };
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

function paintPill(ctx: CanvasRenderingContext2D, label: string, palette: PillPalette): void {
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
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext("2d");

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const geometry = new THREE.PlaneGeometry(PILL_WIDTH_M, PILL_HEIGHT_M);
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

  let label = "";

  function redraw(): void {
    if (!ctx) return;
    paintPill(ctx, label, readPillPalette(document.documentElement));
    texture.needsUpdate = true;
  }

  const stopThemeWatch = createDocumentThemeSource().watch(redraw);

  return {
    mesh,
    material,
    setLabel(next) {
      if (next === label) return;
      label = next;
      redraw();
    },
    dispose() {
      stopThemeWatch();
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
