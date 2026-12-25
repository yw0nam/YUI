// @vitest-environment jsdom
/** Tests for src/renderer/portrait/portrait.ts: the head frame and the offscreen draw's failure paths. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { portraitFrame, renderPortrait, straightAlpha } from "./portrait";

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

describe("straightAlpha", () => {
  it("gives a half-covered edge the colour of the surface it belongs to", () => {
    // sRGB grey 96 at half cover is stored as 69: 0.117 linear, halved, encoded again.
    const [r, g, b, a] = straightAlpha(new Uint8Array([69, 69, 69, 128]), 1);
    for (const channel of [r, g, b]) expect(Math.abs(channel - 96)).toBeLessThanOrEqual(1);
    expect(a).toBe(128);
  });

  it("leaves covered and empty pixels as they are and puts the top row first", () => {
    const bottomRow = [10, 20, 30, 255, 0, 0, 0, 0];
    const topRow = [200, 100, 50, 255, 40, 50, 60, 255];
    expect([...straightAlpha(new Uint8Array([...bottomRow, ...topRow]), 2)]).toEqual([
      ...topRow,
      ...bottomRow,
    ]);
  });
});

function makeVrm(): VRM {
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
    scene,
    humanoid: { getRawBoneNode: (name: string) => bones[name] ?? null },
    materials: [],
  } as unknown as VRM;
}

function makeRenderer(
  render?: (scene: THREE.Scene, camera: THREE.Camera) => void,
  { drawnPixels = [] as number[], pendingRead = false } = {},
) {
  let packBuffer: object | null = pendingRead ? {} : null;
  const gl = {
    PIXEL_PACK_BUFFER: 0x88eb,
    bindBuffer: (_target: number, buffer: object | null) => {
      packBuffer = buffer;
    },
  };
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
    render: vi.fn((scene: THREE.Scene, camera: THREE.Camera) => {
      drawn.push({ scene, target, planes });
      render?.(scene, camera);
    }),
    getContext: () => gl,
    // As WebGL does: a read into memory is refused while a pack buffer is bound.
    readRenderTargetPixels: vi.fn((...args: unknown[]) => {
      if (packBuffer === null) (args[5] as Uint8Array).set(drawnPixels);
    }),
  };
  return {
    renderer: fake as unknown as THREE.WebGLRenderer,
    initialTarget,
    initialPlanes,
    drawn,
  };
}

describe("renderPortrait", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("draws while another readback of the renderer is still pending", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => {},
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AA");
    const { renderer } = makeRenderer(undefined, {
      drawnPixels: [90, 60, 50, 255],
      pendingRead: true,
    });

    const result = renderPortrait({
      renderer,
      vrm: makeVrm(),
      lights: () => [],
      log: { warn: vi.fn() },
    });

    expect(result).toBe("data:image/png;base64,AA");
  });

  it("fails with one warn line and restores the renderer when the readback is empty", () => {
    const vrm = makeVrm();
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
    const vrm = makeVrm();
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
