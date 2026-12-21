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

export type ThemeTokenSpec<K extends string> = Record<
  K,
  { readonly token: string; readonly dawn: string; readonly hearth: string }
>;

const PLANE_TOKENS: ThemeTokenSpec<keyof CanvasPlanePalette> = {
  bg: { token: "--yui-panel-bg", dawn: "oklch(0.975 0.006 85)", hearth: "oklch(0.16 0.014 70)" },
  edge: {
    token: "--yui-edge",
    dawn: "oklch(0.35 0.03 60 / 0.14)",
    hearth: "oklch(0.97 0.01 80 / 0.1)",
  },
  danger: { token: "--yui-danger", dawn: "oklch(0.45 0.13 35)", hearth: "oklch(0.77 0.11 35)" },
  text: { token: "--yui-text", dawn: "oklch(0.27 0.02 60)", hearth: "oklch(0.95 0.012 80)" },
  font: { token: "--yui-font", dawn: FALLBACK_FONT, hearth: FALLBACK_FONT },
};

/** Reads CSS custom properties on `root` with a fallback per theme. */
export function readThemeTokens<K extends string>(
  root: HTMLElement,
  spec: ThemeTokenSpec<K>,
): Record<K, string> {
  const hearth = root.dataset.theme === "hearth";
  const style = getComputedStyle(root);
  const out = {} as Record<K, string>;
  for (const key of Object.keys(spec) as K[]) {
    const entry = spec[key];
    out[key] = style.getPropertyValue(entry.token).trim() || (hearth ? entry.hearth : entry.dawn);
  }
  return out;
}

/** Reads the theme's surface, edge, danger, text and font tokens with a fallback per theme. */
export function readCanvasPlanePalette(root: HTMLElement): CanvasPlanePalette {
  return readThemeTokens(root, PLANE_TOKENS);
}

export interface CanvasPlaneOptions<P = CanvasPlanePalette> {
  canvasPx: { width: number; height: number };
  sizeM: { width: number; height: number };
  readPalette?: (root: HTMLElement) => P;
  paint(ctx: CanvasRenderingContext2D, palette: P): void;
}

export interface CanvasPlane {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  /** Repaints the canvas with the current theme palette and uploads the texture. */
  redraw(): void;
  dispose(): void;
}

/** Creates a transparent canvas-backed PlaneGeometry mesh on TOOL_PANELS_LAYER. */
export function createCanvasPlane<P = CanvasPlanePalette>(
  options: CanvasPlaneOptions<P>,
): CanvasPlane {
  const { canvasPx, sizeM, paint } = options;
  const readPalette =
    options.readPalette ?? (readCanvasPlanePalette as unknown as (root: HTMLElement) => P);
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
    paint(ctx, readPalette(document.documentElement));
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
