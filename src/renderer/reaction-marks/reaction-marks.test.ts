// @vitest-environment jsdom
/** Tests for src/renderer/reaction-marks/reaction-marks.ts — a reaction mark's layer, fade, and side of her head. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REACTION_MARK_IDS } from "../../contract";
import type { ToolPanelPalette } from "../tool-panels/palette";
import { TOOL_PANELS_LAYER } from "../tool-panels/presentation";
import type { ThemeSource } from "../tool-panels/theme";
import { createReactionMarks, type ReactionMarks, SPEECH_MARK_HOLD_S } from "./reaction-marks";

const MOUNT_W = 400;
const MOUNT_H = 600;

const TEST_THEME: ThemeSource = {
  readPalette: () => ({ accent: "#d8933c", ringUnderStroke: "#32281f" }) as ToolPanelPalette,
  watch: () => () => {},
  toThreeColor: (css, out = new THREE.Color()) => out.setStyle(css),
};

/** A 2D context that accepts every call and does nothing. */
function stubContext(): CanvasRenderingContext2D {
  const props: Record<string, unknown> = {};
  return new Proxy(props, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      return () => (prop === "createLinearGradient" ? { addColorStop() {} } : undefined);
    },
    set(target, prop: string, value) {
      target[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

/** A 2D context that records each method call in order and does nothing else. */
function recordingContext(calls: string[]): CanvasRenderingContext2D {
  const props: Record<string, unknown> = {};
  return new Proxy(props, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      return (..._args: unknown[]) => {
        calls.push(prop);
        return prop === "createLinearGradient" ? { addColorStop() {} } : undefined;
      };
    },
    set(target, prop: string, value) {
      target[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

/** True when some stroke closes a path whose recorded calls match `hasShape`. */
function hasStrokedPath(calls: string[], hasShape: (path: string[]) => boolean): boolean {
  let path: string[] = [];
  for (const name of calls) {
    if (name === "beginPath") {
      path = [];
      continue;
    }
    if (name === "stroke") {
      if (hasShape(path)) return true;
      continue;
    }
    path.push(name);
  }
  return false;
}

function makeHeadRig(): { vrm: VRM; head: THREE.Object3D } {
  const scene = new THREE.Group();
  const hips = new THREE.Object3D();
  hips.position.set(0, 1.0, 0);
  const head = new THREE.Object3D();
  head.position.set(0, 1.4, 0);
  scene.add(hips, head);
  scene.updateMatrixWorld(true);
  const byName: Record<string, THREE.Object3D> = { hips, head };
  const vrm = {
    scene,
    humanoid: { getNormalizedBoneNode: (name: string) => byName[name] ?? null },
  } as unknown as VRM;
  return { vrm, head };
}

function makeHarness(): {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  marks: ReactionMarks;
  head: THREE.Object3D;
} {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, MOUNT_W / MOUNT_H, 0.1, 20);
  camera.position.set(0, 1.3, 2.5);
  camera.updateMatrixWorld(true);
  const marks = createReactionMarks({
    scene,
    theme: TEST_THEME,
    mountWidth: () => MOUNT_W,
    mountHeight: () => MOUNT_H,
  });
  const rig = makeHeadRig();
  marks.onVrmLoaded(rig.vrm);
  return { scene, camera, marks, head: rig.head };
}

function onlyMesh(scene: THREE.Scene): THREE.Mesh {
  const meshes: THREE.Mesh[] = [];
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) meshes.push(obj);
  });
  expect(meshes).toHaveLength(1);
  return meshes[0] as THREE.Mesh;
}

function materialOf(mesh: THREE.Mesh): THREE.MeshBasicMaterial {
  return mesh.material as THREE.MeshBasicMaterial;
}

function screenX(point: THREE.Vector3, camera: THREE.PerspectiveCamera): number {
  return (point.clone().project(camera).x * 0.5 + 0.5) * MOUNT_W;
}

describe("createReactionMarks", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() =>
      stubContext()) as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("a shown mark is on TOOL_PANELS_LAYER and reaches opacity 1 after 200 ms of step, and 0 160 ms after hide", () => {
    const h = makeHarness();
    h.marks.show("question", "free");
    h.marks.step(0.2, h.camera);

    const mesh = onlyMesh(h.scene);
    expect(mesh.layers.isEnabled(TOOL_PANELS_LAYER)).toBe(true);
    expect(materialOf(mesh).opacity).toBe(1);

    h.marks.hide();
    h.marks.step(0.16, h.camera);
    expect(materialOf(mesh).opacity).toBe(0);
  });

  it("show(bulb, free) sits right of the head in screen space with hand right and left of it with hand left", () => {
    const screenXFor = (hand: "right" | "left"): { markX: number; headX: number } => {
      const h = makeHarness();
      h.marks.setHand(hand);
      h.marks.show("bulb", "free");
      h.marks.step(0.2, h.camera);
      h.camera.updateMatrixWorld(true);
      h.scene.updateMatrixWorld(true);
      const headWorld = h.head.getWorldPosition(new THREE.Vector3());
      return {
        markX: screenX(onlyMesh(h.scene).position, h.camera),
        headX: screenX(headWorld, h.camera),
      };
    };

    const right = screenXFor("right");
    expect(right.markX).toBeGreaterThan(right.headX);
    const left = screenXFor("left");
    expect(left.markX).toBeLessThan(left.headX);
  });

  it("with reduced motion the scale stays 1 while the opacity rises", () => {
    const h = makeHarness();
    h.marks.setReducedMotion(true);
    h.marks.show("question", "free");
    h.marks.step(0.1, h.camera);

    const mesh = onlyMesh(h.scene);
    const scaleWhileFading = mesh.scale.x;
    expect(materialOf(mesh).opacity).toBeGreaterThan(0);
    expect(materialOf(mesh).opacity).toBeLessThan(1);

    h.marks.step(0.1, h.camera);
    expect(materialOf(mesh).opacity).toBe(1);
    expect(mesh.scale.x).toBe(scaleWhileFading);
  });

  it("a showing mark fades out before another kind fades in", () => {
    const h = makeHarness();
    h.marks.show("question", "free");
    h.marks.step(0.2, h.camera);
    const mesh = onlyMesh(h.scene);
    expect(materialOf(mesh).opacity).toBe(1);

    h.marks.show("bulb", "free");
    h.marks.step(0.08, h.camera);
    const falling = materialOf(mesh).opacity;
    expect(falling).toBeGreaterThan(0);
    expect(falling).toBeLessThan(1);

    h.marks.step(0.08, h.camera);
    expect(materialOf(mesh).opacity).toBe(0);

    h.marks.step(0.1, h.camera);
    const rising = materialOf(mesh).opacity;
    expect(rising).toBeGreaterThan(0);
    expect(rising).toBeLessThan(1);

    h.marks.step(0.1, h.camera);
    expect(materialOf(mesh).opacity).toBe(1);
  });

  it("a bulb strokes the globe and the base as separate paths", () => {
    const calls: string[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() =>
      recordingContext(calls)) as never);
    const h = makeHarness();
    calls.length = 0;

    h.marks.show("bulb", "free");
    h.marks.step(0.05, h.camera);

    // The globe's four bezier curves never share a path with something else drawn over it.
    expect(
      hasStrokedPath(calls, (path) => path.filter((name) => name === "bezierCurveTo").length >= 2),
    ).toBe(true);
    // The base's two straight caps are their own path, not the rays' three.
    expect(
      hasStrokedPath(
        calls,
        (path) =>
          path.filter((name) => name === "moveTo").length === 2 &&
          path.filter((name) => name === "lineTo").length === 2 &&
          !path.includes("bezierCurveTo"),
      ),
    ).toBe(true);
  });

  it("anchors blush lower at cheek height than head-anchored marks", () => {
    const screenY = (kind: string): number => {
      const h = makeHarness();
      h.marks.show(kind as never, "free");
      h.marks.step(0.2, h.camera);
      const projected = onlyMesh(h.scene).position.clone().project(h.camera);
      return (0.5 - projected.y * 0.5) * MOUNT_H;
    };

    expect(screenY("blush")).toBeGreaterThan(screenY("question"));
  });

  it("flips to the opposite side when the preferred side lacks head clearance", () => {
    const h = makeHarness();
    // Place head near the right side so right clearance is < 14 px while head stays inside the mount.
    h.head.position.set(0.24, 1.4, 0);
    h.head.updateMatrixWorld(true);
    h.marks.setHand("right");
    h.marks.show("exclamation" as never, "free");
    h.marks.step(0.2, h.camera);

    const headX = screenX(h.head.getWorldPosition(new THREE.Vector3()), h.camera);
    const markX = screenX(onlyMesh(h.scene).position, h.camera);
    expect(markX).toBeLessThan(headX);
  });

  it("stays on her hand's side while her head sways with room on both sides", () => {
    const h = makeHarness();
    h.marks.setHand("right");
    h.marks.show("zzz", "free");
    const swaysM = Array.from({ length: 41 }, (_, i) => -0.05 + i * 0.0025);
    const leftOfHead = swaysM.filter((x) => {
      h.head.position.x = x;
      h.head.updateMatrixWorld(true);
      h.marks.step(1 / 60, h.camera);
      return onlyMesh(h.scene).position.x < x;
    });
    expect(leftOfHead).toEqual([]);
  });

  it("harmonizes bulb core stroke width to 34 units for 21 px legibility", () => {
    const widths: number[] = [];
    const props: Record<string, unknown> = {};
    const proxy = new Proxy(props, {
      get(target, prop: string) {
        if (prop in target) return target[prop];
        return (..._args: unknown[]) => {
          if (prop === "stroke" && typeof target.lineWidth === "number") {
            widths.push(target.lineWidth);
          }
          return prop === "createLinearGradient" ? { addColorStop() {} } : undefined;
        };
      },
      set(target, prop: string, value) {
        target[prop] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => proxy) as never);
    const h = makeHarness();
    widths.length = 0;

    h.marks.show("bulb", "free");
    h.marks.step(0.05, h.camera);

    expect(widths).toContain(34);
  });

  it("paints all ten reaction marks without throwing", () => {
    const h = makeHarness();
    for (const id of REACTION_MARK_IDS) {
      h.marks.showCue(id);
      h.marks.step(0.16, h.camera);
      h.marks.step(0.2, h.camera);
    }
    expect(onlyMesh(h.scene).visible).toBe(true);
  });

  it("auto-exits a cue mark after 0.2 s enter, 1.2 s hold, and 0.16 s exit while reporting converging", () => {
    const h = makeHarness();
    h.marks.showCue("anger");
    h.marks.step(0.2, h.camera);
    const mesh = onlyMesh(h.scene);
    expect(materialOf(mesh).opacity).toBe(1);
    expect(h.marks.isConverging()).toBe(true);

    h.marks.step(SPEECH_MARK_HOLD_S, h.camera);
    expect(materialOf(mesh).opacity).toBe(1);

    h.marks.step(0.16, h.camera);
    expect(materialOf(mesh).opacity).toBe(0);
    expect(h.marks.isConverging()).toBe(false);
  });

  it("lets a cue mark beat Puzzled marks and ignores tool-panel hide while a cue owns the slot", () => {
    const h = makeHarness();
    const port = h.marks.forToolPanels();
    port.show("question", "free", "right");
    h.marks.step(0.2, h.camera);
    expect(materialOf(onlyMesh(h.scene)).opacity).toBe(1);

    h.marks.showCue("anger");
    // Even if Puzzled calls hide and show while cue is pending/active, cue owns the slot.
    port.hide();
    port.show("bulb", "free", "right");
    h.marks.step(0.16, h.camera);
    h.marks.step(0.2, h.camera);
    expect(materialOf(onlyMesh(h.scene)).opacity).toBe(1);
    port.hide();
    h.marks.step(0.16, h.camera);
    expect(materialOf(onlyMesh(h.scene)).opacity).toBe(1);
  });

  it("hides immediately and suppresses both cue and Puzzled marks when disabled", () => {
    const h = makeHarness();
    const port = h.marks.forToolPanels();
    h.marks.showCue("exclamation");
    h.marks.step(0.2, h.camera);
    expect(materialOf(onlyMesh(h.scene)).opacity).toBe(1);

    h.marks.setEnabled(false);
    expect(materialOf(onlyMesh(h.scene)).opacity).toBe(0);

    h.marks.showCue("anger");
    port.show("question", "free", "right");
    h.marks.step(0.2, h.camera);
    expect(materialOf(onlyMesh(h.scene)).opacity).toBe(0);
  });

  it("keeps Puzzled's latched hand separate from the cue hand preference", () => {
    const h = makeHarness();
    const port = h.marks.forToolPanels();
    h.marks.setHand("right");
    port.show("question", "free", "left");
    h.marks.step(0.2, h.camera);
    const headX = screenX(h.head.getWorldPosition(new THREE.Vector3()), h.camera);
    expect(screenX(onlyMesh(h.scene).position, h.camera)).toBeLessThan(headX);

    h.marks.showCue("note");
    h.marks.step(0.16, h.camera);
    h.marks.step(0.2, h.camera);
    expect(screenX(onlyMesh(h.scene).position, h.camera)).toBeGreaterThan(headX);
  });

  it("keeps zero tilt and scale 1 under reduced motion for tilted marks", () => {
    const h = makeHarness();
    h.marks.setReducedMotion(true);
    h.marks.showCue("anger");
    h.marks.step(0.1, h.camera);
    const mesh = onlyMesh(h.scene);
    const midScale = mesh.scale.x;
    expect(mesh.quaternion.angleTo(h.camera.quaternion)).toBeCloseTo(0, 6);
    h.marks.step(0.1, h.camera);
    expect(mesh.scale.x).toBe(midScale);
    expect(mesh.quaternion.angleTo(h.camera.quaternion)).toBeCloseTo(0, 6);
  });
});
