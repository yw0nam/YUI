/** Texture, canvas, and mesh lifecycle for the three tool panels, owning ripple, outcome, and marked state. */

import * as THREE from "three";
import { TOOL_KINDS, type ToolKind } from "../../contract";
import { inverseSurfaceEase, surfaceEase } from "./easing";
import {
  drawDoneOverlay,
  drawFailedOverlay,
  drawMarkedOverlay,
  drawPanelBaseCard,
  drawTapRipple,
  type PanelCanvasMetrics,
} from "./overlays";
import type { ToolPanelPalette } from "./palette";
import { TOOL_PANELS_LAYER, type ToolPanelOutcome } from "./presentation";

const PANEL_CANVAS_WIDTH = 768;
const PANEL_CANVAS_HEIGHT = 480;
const PANEL_CARD_INSET_PX = 34;
const PANEL_CARD_RADIUS_PX = 18;
const RIPPLE_EDGE_PAD_PX = 10;
const RIPPLE_DURATION_S = 0.35;
const OUTCOME_FADE_IN_S = 0.14;
const OUTCOME_HOLD_S = 0.7;
const OUTCOME_FADE_OUT_S = 0.3;
const OUTCOME_TOTAL_S = OUTCOME_FADE_IN_S + OUTCOME_HOLD_S + OUTCOME_FADE_OUT_S;
/** Draw order of the tool panel art on the tool panels' layer. */
export const PANEL_RENDER_ORDER = 3;

export const PANEL_ASPECT = PANEL_CANVAS_HEIGHT / PANEL_CANVAS_WIDTH;

/** Opacity of an outcome mark `ageS` seconds after it started: in, hold, out. */
function outcomeAlpha(ageS: number): number {
  if (ageS < OUTCOME_FADE_IN_S) return surfaceEase(ageS / OUTCOME_FADE_IN_S);
  const outS = ageS - OUTCOME_FADE_IN_S - OUTCOME_HOLD_S;
  if (outS <= 0) return 1;
  return Math.max(0, 1 - outS / OUTCOME_FADE_OUT_S);
}

const CANVAS_METRICS: PanelCanvasMetrics = {
  width: PANEL_CANVAS_WIDTH,
  height: PANEL_CANVAS_HEIGHT,
  inset: PANEL_CARD_INSET_PX,
  radius: PANEL_CARD_RADIUS_PX,
};

/** Read-only scene handle for one tool panel; effect flags live privately inside the kit. */
export interface ToolPanelHandle {
  readonly kind: ToolKind;
  readonly group: THREE.Group;
  readonly material: THREE.MeshBasicMaterial;
  readonly width: number;
}

export interface ToolPanelArtKit {
  readonly panels: readonly ToolPanelHandle[];
  byKind(kind: ToolKind): ToolPanelHandle;
  setPanelWidth(kind: ToolKind, width: number, scaleFactor?: number): void;
  setPalette(palette: ToolPanelPalette): void;
  tick(dt: number): void;
  /** True while a ripple or an outcome mark still changes a canvas. */
  isAnimating(): boolean;
  isMarked(kind: ToolKind): boolean;
  anyMarked(): boolean;
  tap(kind: ToolKind, localX: number, localY: number): void;
  /** Flashes the done check or failed cross; the same mark already showing restarts from its current opacity, the opposite one replaces it. */
  markOutcome(kind: ToolKind, outcome: ToolPanelOutcome): void;
  setMarked(kind: ToolKind, marked: boolean): void;
  clearEffects(kind: ToolKind): void;
  dispose(): void;
}

interface InternalPanel {
  readonly kind: ToolKind;
  readonly group: THREE.Group;
  readonly material: THREE.MeshBasicMaterial;
  readonly texture: THREE.CanvasTexture;
  readonly ctx: CanvasRenderingContext2D;
  readonly baseCanvas: HTMLCanvasElement;
  readonly baseCtx: CanvasRenderingContext2D;
  width: number;
  ripple: { centerX: number; centerY: number; ageS: number } | null;
  outcome: { kind: ToolPanelOutcome; ageS: number } | null;
  marked: boolean;
}

/** Creates the three canvas-backed panel meshes on TOOL_PANELS_LAYER. */
export function createToolPanelArtKit(
  initialWidth: number,
  initialPalette: ToolPanelPalette,
): ToolPanelArtKit {
  let palette = initialPalette;
  const sharedGeometry = new THREE.PlaneGeometry(1, 1);

  function repaint(panel: InternalPanel): void {
    panel.ctx.clearRect(0, 0, PANEL_CANVAS_WIDTH, PANEL_CANVAS_HEIGHT);
    panel.ctx.drawImage(panel.baseCanvas, 0, 0);
    if (panel.marked) drawMarkedOverlay(panel.ctx, CANVAS_METRICS, palette);
    if (panel.outcome !== null) {
      const alpha = outcomeAlpha(panel.outcome.ageS);
      if (panel.outcome.kind === "failed") {
        drawFailedOverlay(panel.ctx, CANVAS_METRICS, palette, alpha);
      } else {
        drawDoneOverlay(panel.ctx, CANVAS_METRICS, palette, alpha);
      }
    }
    if (panel.ripple) {
      drawTapRipple(
        panel.ctx,
        {
          centerX: panel.ripple.centerX,
          centerY: panel.ripple.centerY,
          ageS: panel.ripple.ageS,
          durationS: RIPPLE_DURATION_S,
        },
        palette,
      );
    }
    panel.texture.needsUpdate = true;
  }

  const internals: InternalPanel[] = TOOL_KINDS.map((kind) => {
    const baseCanvas = document.createElement("canvas");
    baseCanvas.width = PANEL_CANVAS_WIDTH;
    baseCanvas.height = PANEL_CANVAS_HEIGHT;
    const baseCtx = baseCanvas.getContext("2d");
    if (!baseCtx) throw new Error("2d context unavailable");
    drawPanelBaseCard(baseCtx, kind, CANVAS_METRICS, palette);

    const canvas = document.createElement("canvas");
    canvas.width = PANEL_CANVAS_WIDTH;
    canvas.height = PANEL_CANVAS_HEIGHT;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2d context unavailable");

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;

    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: true,
    });
    const mesh = new THREE.Mesh(sharedGeometry, material);
    mesh.layers.set(TOOL_PANELS_LAYER);
    mesh.renderOrder = PANEL_RENDER_ORDER;

    const group = new THREE.Group();
    group.layers.set(TOOL_PANELS_LAYER);
    group.visible = false;
    group.add(mesh);

    const panel: InternalPanel = {
      kind,
      group,
      material,
      texture,
      ctx,
      baseCanvas,
      baseCtx,
      width: initialWidth,
      ripple: null,
      outcome: null,
      marked: false,
    };
    repaint(panel);
    return panel;
  });

  const byKindMap = new Map<ToolKind, InternalPanel>(internals.map((p) => [p.kind, p]));
  const lookup = (kind: ToolKind): InternalPanel => {
    const panel = byKindMap.get(kind);
    if (!panel) throw new Error(`missing panel ${kind}`);
    return panel;
  };

  function setPanelWidth(kind: ToolKind, width: number, scaleFactor = 1): void {
    const panel = lookup(kind);
    panel.width = width;
    const scaled = width * scaleFactor;
    panel.group.scale.set(scaled, scaled * PANEL_ASPECT, 1);
  }
  for (const panel of internals) setPanelWidth(panel.kind, initialWidth);

  return {
    panels: internals,
    byKind: lookup,
    setPanelWidth,
    setPalette(next) {
      palette = next;
      for (const panel of internals) {
        drawPanelBaseCard(panel.baseCtx, panel.kind, CANVAS_METRICS, palette);
        repaint(panel);
      }
    },
    tick(dt) {
      for (const panel of internals) {
        const hadOutcome = panel.outcome !== null;
        if (!panel.ripple && !hadOutcome) continue;
        if (panel.ripple) {
          panel.ripple.ageS += dt;
          if (panel.ripple.ageS > RIPPLE_DURATION_S) panel.ripple = null;
        }
        if (panel.outcome !== null) {
          panel.outcome.ageS += dt;
          if (panel.outcome.ageS >= OUTCOME_TOTAL_S) panel.outcome = null;
        }
        repaint(panel);
      }
    },
    isAnimating: () => internals.some((p) => p.ripple !== null || p.outcome !== null),
    isMarked: (kind) => lookup(kind).marked,
    anyMarked: () => internals.some((p) => p.marked),
    tap(kind, localX, localY) {
      const panel = lookup(kind);
      const pad = PANEL_CARD_INSET_PX + RIPPLE_EDGE_PAD_PX;
      const centerX = THREE.MathUtils.clamp(
        (localX + 0.5) * PANEL_CANVAS_WIDTH,
        pad,
        PANEL_CANVAS_WIDTH - pad,
      );
      const centerY = THREE.MathUtils.clamp(
        (0.5 - localY) * PANEL_CANVAS_HEIGHT,
        pad,
        PANEL_CANVAS_HEIGHT - pad,
      );
      panel.ripple = { centerX, centerY, ageS: 0 };
      repaint(panel);
    },
    markOutcome(kind, next) {
      const panel = lookup(kind);
      if (panel.outcome?.kind === next) {
        panel.outcome.ageS =
          OUTCOME_FADE_IN_S * inverseSurfaceEase(outcomeAlpha(panel.outcome.ageS));
      } else {
        panel.outcome = { kind: next, ageS: 0 };
      }
      repaint(panel);
    },
    setMarked(kind, marked) {
      const panel = lookup(kind);
      if (panel.marked === marked) return;
      panel.marked = marked;
      repaint(panel);
    },
    clearEffects(kind) {
      const panel = lookup(kind);
      if (!panel.ripple && !panel.marked && panel.outcome === null) return;
      panel.ripple = null;
      panel.outcome = null;
      panel.marked = false;
      repaint(panel);
    },
    dispose() {
      sharedGeometry.dispose();
      for (const panel of internals) {
        panel.texture.dispose();
        panel.material.dispose();
      }
    },
  };
}
