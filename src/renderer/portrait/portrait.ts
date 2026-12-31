/** The 128 px PNG portrait of a loaded model's head, drawn offscreen from the page renderer. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { Logger } from "../../logger";

const PORTRAIT_SIZE = 128;
const CAMERA_FOV_DEG = 20;
const FRAME_SCALE = 1.35;

export function portraitFrame(input: {
  headX: number;
  neckY: number;
  topY: number;
}): { x: number; y: number; side: number } | null {
  const { headX, neckY, topY } = input;
  if (topY <= neckY) return null;
  return { x: headX, y: (topY + neckY) / 2, side: FRAME_SCALE * (topY - neckY) };
}

function hasVisiblePixel(pixels: Uint8Array): boolean {
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] !== 0) return true;
  }
  return false;
}

/** A readback as canvas pixels: rows top first, the alpha divided out in linear light, where the GPU blended it. */
export function straightAlpha(pixels: Uint8Array, size: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels.length);
  const rowBytes = size * 4;
  const color = new THREE.Color();
  for (let y = 0; y < size; y++) {
    const row = (size - 1 - y) * rowBytes;
    out.set(pixels.subarray(row, row + rowBytes), y * rowBytes);
  }
  for (let i = 0; i < out.length; i += 4) {
    const alpha = out[i + 3] / 255;
    if (alpha === 0 || alpha === 1) continue;
    color.setRGB(out[i] / 255, out[i + 1] / 255, out[i + 2] / 255).convertSRGBToLinear();
    color.multiplyScalar(1 / alpha).convertLinearToSRGB();
    out[i] = color.r * 255;
    out[i + 1] = color.g * 255;
    out[i + 2] = color.b * 255;
  }
  return out;
}

function pixelsToPng(pixels: Uint8Array): string {
  const canvas = document.createElement("canvas");
  canvas.width = PORTRAIT_SIZE;
  canvas.height = PORTRAIT_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  const image = ctx.createImageData(PORTRAIT_SIZE, PORTRAIT_SIZE);
  image.data.set(straightAlpha(pixels, PORTRAIT_SIZE));
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}

export function renderPortrait(deps: {
  renderer: THREE.WebGLRenderer;
  vrm: VRM;
  lights: () => THREE.Light[];
  log: Pick<Logger, "warn">;
}): string | null {
  const { renderer, vrm, lights, log } = deps;
  const fail = (detail: Record<string, unknown>): null => {
    log.warn("portrait_failed", detail);
    return null;
  };
  let scene: THREE.Scene | undefined;
  let target: THREE.WebGLRenderTarget | undefined;
  let previousTarget: THREE.WebGLRenderTarget | null | undefined;
  let previousClipping: THREE.Plane[] | undefined;
  try {
    previousTarget = renderer.getRenderTarget();
    previousClipping = renderer.clippingPlanes;
    renderer.clippingPlanes = [];
    target = new THREE.WebGLRenderTarget(PORTRAIT_SIZE, PORTRAIT_SIZE, {
      samples: 4,
      colorSpace: THREE.SRGBColorSpace,
    });

    for (const material of vrm.materials ?? []) {
      const m = material as THREE.Material & { update?: (delta: number) => void };
      if (typeof m.update === "function") m.update(0);
    }
    scene = new THREE.Scene();
    for (const light of lights()) scene.add(light);
    scene.add(vrm.scene);
    vrm.scene.updateWorldMatrix(true, true);

    const head = vrm.humanoid?.getRawBoneNode("head") ?? null;
    if (!head) return fail({ reason: "no_head" });
    const neck = vrm.humanoid?.getRawBoneNode("neck") ?? null;

    const headPos = head.getWorldPosition(new THREE.Vector3());
    const neckY = neck ? neck.getWorldPosition(new THREE.Vector3()).y : headPos.y;
    const topY = new THREE.Box3().setFromObject(vrm.scene).max.y;
    const frame = portraitFrame({ headX: headPos.x, neckY, topY });
    if (!frame) return fail({ reason: "no_frame" });

    const camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, 1, 0.05, 20);
    camera.position.set(
      frame.x,
      frame.y,
      headPos.z + frame.side / 2 / Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV_DEG / 2)),
    );
    camera.lookAt(frame.x, frame.y, headPos.z);

    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    const pixels = new Uint8Array(PORTRAIT_SIZE * PORTRAIT_SIZE * 4);
    // A pending readRenderTargetPixelsAsync leaves its pack buffer bound, and WebGL refuses this read then; it binds its own again.
    const gl = renderer.getContext() as WebGL2RenderingContext;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    renderer.readRenderTargetPixels(target, 0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE, pixels);

    if (!hasVisiblePixel(pixels)) return fail({ reason: "empty" });
    return pixelsToPng(pixels);
  } catch (error) {
    return fail({ error: String(error) });
  } finally {
    if (previousClipping !== undefined) renderer.clippingPlanes = previousClipping;
    if (previousTarget !== undefined) renderer.setRenderTarget(previousTarget);
    target?.dispose();
    if (scene) scene.remove(vrm.scene);
  }
}
