/** Shared canvas-textured plane on TOOL_PANELS_LAYER and its theme-token palette reader. */

import * as THREE from "three";
import { PANEL_RENDER_ORDER } from "./panel-art";
import { TOOL_PANELS_LAYER } from "./presentation";
import { createDocumentThemeSource } from "./theme";

const FALLBACK_FONT = '"Pretendard JP Variable", system-ui, -apple-system, "Segoe UI", sans-serif';

export interface CanvasPlanePalette {
  bg: string;
  edge: string;
  danger: string;
  text: string;
  font: string;
}

const DAWN_FALLBACK: CanvasPlanePalette = {
  bg: "oklch(0.975 0.006 85)",
  edge: "oklch(0.35 0.03 60 / 0.14)",
  danger: "oklch(0.45 0.13 35)",
  text: "oklch(0.27 0.02 60)",
  font: FALLBACK_FONT,
};

const HEARTH_FALLBACK: CanvasPlanePalette = {
  bg: "oklch(0.16 0.014 70)",
  edge: "oklch(0.97 0.01 80 / 0.1)",
  danger: "oklch(0.77 0.11 35)",
  text: "oklch(0.95 0.012 80)",
  font: FALLBACK_FONT,
};

/** Reads the theme's surface, edge, danger, text and font tokens with a fallback per theme. */
export function readCanvasPlanePalette(root: HTMLElement): CanvasPlanePalette {
  const fallback = root.dataset.theme === "hearth" ? HEARTH_FALLBACK : DAWN_FALLBACK;
  const style = getComputedStyle(root);
  const token = (name: string, def: string): string => style.getPropertyValue(name).trim() || def;
  return {
    bg: token("--yui-panel-bg", fallback.bg),
    edge: token("--yui-edge", fallback.edge),
    danger: token("--yui-danger", fallback.danger),
    text: token("--yui-text", fallback.text),
    font: token("--yui-font", fallback.font),
  };
}

export interface CanvasPlaneOptions {
  canvasPx: { width: number; height: number };
  sizeM: { width: number; height: number };
  paint(ctx: CanvasRenderingContext2D, palette: CanvasPlanePalette): void;
}

export interface CanvasPlane {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  /** Repaints the canvas with the current theme palette and uploads the texture. */
  redraw(): void;
  dispose(): void;
}

/** Creates a transparent canvas-backed PlaneGeometry mesh on TOOL_PANELS_LAYER. */
export function createCanvasPlane(options: CanvasPlaneOptions): CanvasPlane {
  const { canvasPx, sizeM, paint } = options;
  const canvas = document.createElement("canvas");
  canvas.width = canvasPx.width;
  canvas.height = canvasPx.height;
  const ctx = canvas.getContext("2d");

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const geometry = new THREE.PlaneGeometry(sizeM.width, sizeM.height);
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
    paint(ctx, readCanvasPlanePalette(document.documentElement));
    texture.needsUpdate = true;
  }

  const stopThemeWatch = createDocumentThemeSource().watch(redraw);

  return {
    mesh,
    material,
    redraw,
    dispose() {
      stopThemeWatch();
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
