/** Tests for src/renderer/portrait/portrait.ts: the head frame and the offscreen draw's failure paths. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { portraitFrame, renderPortrait } from "./portrait";

describe("portraitFrame", () => {
  it("frames the head between the neck and the top", () => {
    expect(portraitFrame({ headX: 0.25, neckY: 1.0, topY: 1.5 })).toEqual({
      x: 0.25,
      y: 1.25,
      side: 0.675,
    });
  });

  it("returns null when the top is not above the neck", () => {
    expect(portraitFrame({ headX: 0.25, neckY: 1.5, topY: 1.5 })).toBeNull();
    expect(portraitFrame({ headX: 0.25, neckY: 1.6, topY: 1.5 })).toBeNull();
  });
});

function makeVrm(): { vrm: VRM; head: THREE.Object3D } {
  const scene = new THREE.Group();
  const head = new THREE.Object3D();
  head.position.set(0.1, 1.5, 0.05);
  const neck = new THREE.Object3D();
  neck.position.set(0.1, 1.35, 0.0);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.5, 0.2));
  body.position.set(0.1, 1.35, 0);
  scene.add(head, neck, body);
  const bones: Record<string, THREE.Object3D> = { head, neck };
  return {
    vrm: {
      scene,
      humanoid: { getRawBoneNode: (name: string) => bones[name] ?? null },
      materials: [],
    } as unknown as VRM,
    head,
  };
}

function makeRenderer(render?: (scene: THREE.Scene, camera: THREE.Camera) => void) {
  const initialTarget = new THREE.WebGLRenderTarget(1, 1);
  const initialPlanes = [new THREE.Plane()];
  let target: THREE.WebGLRenderTarget | null = initialTarget;
  let planes: THREE.Plane[] = initialPlanes;
  const drawn: Array<{
    scene: THREE.Scene;
    target: THREE.WebGLRenderTarget | null;
    planes: THREE.Plane[];
  }> = [];
  const fake = {
    get clippingPlanes() {
      return planes;
    },
    set clippingPlanes(value: THREE.Plane[]) {
      planes = value;
    },
    getRenderTarget: () => target,
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => {
      target = next;
    },
    clear: vi.fn(),
    render: vi.fn((scene: THREE.Scene, camera: THREE.Camera) => {
      drawn.push({ scene, target, planes });
      render?.(scene, camera);
    }),
    readRenderTargetPixels: vi.fn(),
  };
  return {
    renderer: fake as unknown as THREE.WebGLRenderer,
    initialTarget,
    initialPlanes,
    drawn,
  };
}

describe("renderPortrait", () => {
  it("fails with one warn line and restores the renderer when the readback is empty", () => {
    const { vrm } = makeVrm();
    const harness = makeRenderer();
    const warn = vi.fn();

    const result = renderPortrait({
      renderer: harness.renderer,
      vrm,
      lights: () => [],
      log: { warn },
    });

    expect(result).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toBe("portrait_failed");
    expect(harness.drawn).toHaveLength(1);
    expect(harness.drawn[0].planes).toEqual([]);
    expect(harness.drawn[0].target).not.toBe(harness.initialTarget);
    expect(harness.renderer.clippingPlanes).toBe(harness.initialPlanes);
    expect(harness.renderer.getRenderTarget()).toBe(harness.initialTarget);
    expect(harness.drawn[0].scene.children).not.toContain(vrm.scene);
  });

  it("fails with one warn line and restores the renderer when the draw throws", () => {
    const { vrm } = makeVrm();
    const harness = makeRenderer(() => {
      throw new Error("gpu lost");
    });
    const warn = vi.fn();

    const result = renderPortrait({
      renderer: harness.renderer,
      vrm,
      lights: () => [],
      log: { warn },
    });

    expect(result).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toBe("portrait_failed");
    expect(harness.drawn).toHaveLength(1);
    expect(harness.renderer.clippingPlanes).toBe(harness.initialPlanes);
    expect(harness.renderer.getRenderTarget()).toBe(harness.initialTarget);
    expect(harness.drawn[0].scene.children).not.toContain(vrm.scene);
  });
});
