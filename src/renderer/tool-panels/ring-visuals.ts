/** Scene-object lifecycle for the tool-panel ring line, panel art kit, and theme colour updates. */

import * as THREE from "three";
import type { ToolPanelPalette } from "./palette";
import { createToolPanelArtKit, type ToolPanelArtKit } from "./panel-art";
import { TOOL_PANELS_LAYER } from "./presentation";
import type { PanelPlacement } from "./ring-layout";
import type { ThemeSource } from "./theme";

const RING_UNDER_TUBE_M = 0.0038;
const RING_UNDER_RADIAL_SEGMENTS = 10;
const RING_MAIN_TUBE_M = 0.0022;
const RING_MAIN_RADIAL_SEGMENTS = 8;
const RING_TUBULAR_SEGMENTS = 160;
const RING_UNDER_RENDER_ORDER = 1;
const RING_MAIN_RENDER_ORDER = 2;
const RING_UNDER_ALPHA = 0.34;
const RING_MAIN_ALPHA = 0.62;
const VISIBLE_ALPHA_THRESHOLD = 0.012;

export interface RingVisuals {
  artKit(): ToolPanelArtKit | null;
  build(placement: PanelPlacement): void;
  placeRing(origin: THREE.Vector3, ringY: number): void;
  fadeRing(alpha: number, visible: boolean): void;
  clear(): void;
  dispose(): void;
}

interface RingVisualsDeps {
  scene: THREE.Scene;
  theme: ThemeSource;
  createArtKit?: (initialWidth: number, initialPalette: ToolPanelPalette) => ToolPanelArtKit;
}

/** Owns the scene group, torus ring line, panel art kit, and theme-change colour sync. */
export function createRingVisuals(deps: RingVisualsDeps): RingVisuals {
  const { scene, theme } = deps;
  const makeArtKit = deps.createArtKit ?? createToolPanelArtKit;

  let palette: ToolPanelPalette = theme.readPalette();
  let artKit: ToolPanelArtKit | null = null;
  let ringUnderMat: THREE.MeshBasicMaterial | null = null;
  let ringMainMat: THREE.MeshBasicMaterial | null = null;
  let ringUnderMesh: THREE.Mesh | null = null;
  let ringMainMesh: THREE.Mesh | null = null;

  const root = new THREE.Group();
  root.layers.set(TOOL_PANELS_LAYER);
  const ringGroup = new THREE.Group();
  ringGroup.layers.set(TOOL_PANELS_LAYER);
  ringGroup.visible = false;
  root.add(ringGroup);

  function applyPalette(next: ToolPanelPalette): void {
    palette = next;
    artKit?.setPalette(palette);
    if (ringUnderMat) theme.toThreeColor(palette.ringUnderStroke, ringUnderMat.color);
    if (ringMainMat) theme.toThreeColor(palette.accent, ringMainMat.color);
  }

  const stopThemeWatch = theme.watch(() => applyPalette(theme.readPalette()));

  function clear(): void {
    if (ringUnderMesh) {
      ringGroup.remove(ringUnderMesh);
      ringUnderMesh.geometry.dispose();
      ringUnderMesh = null;
    }
    if (ringMainMesh) {
      ringGroup.remove(ringMainMesh);
      ringMainMesh.geometry.dispose();
      ringMainMesh = null;
    }
    ringUnderMat?.dispose();
    ringUnderMat = null;
    ringMainMat?.dispose();
    ringMainMat = null;
    if (artKit) {
      for (const panel of artKit.panels) root.remove(panel.group);
      artKit.dispose();
      artKit = null;
    }
    if (root.parent) scene.remove(root);
  }

  function build(placement: PanelPlacement): void {
    clear();
    artKit = makeArtKit(placement.orbitPanelW, palette);
    for (const panel of artKit.panels) root.add(panel.group);

    ringUnderMat = new THREE.MeshBasicMaterial({
      color: theme.toThreeColor(palette.ringUnderStroke),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    ringMainMat = new THREE.MeshBasicMaterial({
      color: theme.toThreeColor(palette.accent),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    ringUnderMesh = new THREE.Mesh(
      new THREE.TorusGeometry(
        placement.orbitRadius,
        RING_UNDER_TUBE_M,
        RING_UNDER_RADIAL_SEGMENTS,
        RING_TUBULAR_SEGMENTS,
      ),
      ringUnderMat,
    );
    ringUnderMesh.rotation.x = -Math.PI / 2;
    ringUnderMesh.layers.set(TOOL_PANELS_LAYER);
    ringUnderMesh.renderOrder = RING_UNDER_RENDER_ORDER;

    ringMainMesh = new THREE.Mesh(
      new THREE.TorusGeometry(
        placement.orbitRadius,
        RING_MAIN_TUBE_M,
        RING_MAIN_RADIAL_SEGMENTS,
        RING_TUBULAR_SEGMENTS,
      ),
      ringMainMat,
    );
    ringMainMesh.rotation.x = -Math.PI / 2;
    ringMainMesh.layers.set(TOOL_PANELS_LAYER);
    ringMainMesh.renderOrder = RING_MAIN_RENDER_ORDER;

    ringGroup.add(ringUnderMesh, ringMainMesh);
    ringGroup.visible = false;
    scene.add(root);
  }

  return {
    artKit: () => artKit,
    build,
    placeRing(origin, ringY) {
      ringGroup.position.set(origin.x, origin.y + ringY, origin.z);
    },
    fadeRing(alpha, visible) {
      ringGroup.visible = visible && alpha > VISIBLE_ALPHA_THRESHOLD;
      if (ringUnderMat && ringMainMat) {
        ringUnderMat.opacity = RING_UNDER_ALPHA * alpha;
        ringMainMat.opacity = RING_MAIN_ALPHA * alpha;
      }
    },
    clear,
    dispose() {
      stopThemeWatch();
      clear();
    },
  };
}
