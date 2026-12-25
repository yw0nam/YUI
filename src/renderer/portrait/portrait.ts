/** The 128 px PNG portrait of a loaded model's head, drawn offscreen from the page renderer. */

import type { VRM } from "@pixiv/three-vrm";
import type * as THREE from "three";
import type { Logger } from "../../logger";

export function portraitFrame(_input: {
  headX: number;
  neckY: number;
  topY: number;
}): { x: number; y: number; side: number } | null {
  return { x: 0, y: 0, side: 0 };
}

export function renderPortrait(_deps: {
  renderer: THREE.WebGLRenderer;
  vrm: VRM;
  lights: () => THREE.Light[];
  log: Pick<Logger, "warn">;
}): string | null {
  return null;
}
