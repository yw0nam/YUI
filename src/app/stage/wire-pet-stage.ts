/** The stage's camera wiring — wheel zoom, persisted camera/throttle flow, and the feet-follow input anchor. */

import { readCharacterAnchor } from "../../io/window/geometry/footprint";
import type { Renderer } from "../../renderer";
import { nextZoom } from "../../renderer/camera/camera-fit";
import {
  CAMERA_WHEEL_SENSITIVITY,
  CAMERA_ZOOM_MAX,
  CAMERA_ZOOM_MIN,
} from "../../settings/avatar/camera-settings";
import type { SettingsStores } from "../../settings/settings-stores";
import {
  INPUT_ANCHOR_EPSILON_PX,
  INPUT_ANCHOR_MIN_BOTTOM_PX,
  INPUT_FEET_GAP_PX,
  inputBottomFromAnchor,
} from "../../ui/surfaces/anchor";
import type { Surfaces } from "../../ui/surfaces/surfaces";

export function wireCamera(deps: {
  stage: HTMLElement;
  renderer: Pick<Renderer, "setZoom" | "setOrbit" | "setIdleThrottleEnabled">;
  cameraSettings: Pick<SettingsStores["cameraSettings"], "get" | "setZoom" | "subscribe">;
  idleThrottleSettings: Pick<SettingsStores["idleThrottleSettings"], "get" | "subscribe">;
}): {
  dispose(): void;
  /** Ignores the plain wheel's zoom while `isLocked` holds; the wheel stays the page's to claim. */
  lockWheelZoom(isLocked: () => boolean): void;
} {
  let wheelLocked = (): boolean => false;
  // Character scale via mouse wheel: clamp bounds and sensitivity are io constants, persist is owned by store.
  // Drag uses pointerdown only, so no conflict with wheel (gesture/window-drag.ts).
  const onWheelZoom = (e: WheelEvent): void => {
    if (e.ctrlKey) return; // ctrl+wheel is window-resize gesture (window-resize-source).
    e.preventDefault();
    if (wheelLocked()) return;
    const next = nextZoom(deps.cameraSettings.get().zoom, e.deltaY, {
      min: CAMERA_ZOOM_MIN,
      max: CAMERA_ZOOM_MAX,
      sensitivity: CAMERA_WHEEL_SENSITIVITY,
    });
    deps.cameraSettings.setZoom(next);
  };
  deps.stage.addEventListener("wheel", onWheelZoom, { passive: false });
  // Camera zoom: apply the persisted zoom ratio at boot, flow to the renderer on each change (wheel/cross-window).
  const apply = (): void => {
    const s = deps.cameraSettings.get();
    deps.renderer.setZoom(s.zoom);
    deps.renderer.setOrbit({ azimuth: s.azimuth, polar: s.polar });
  };
  apply();
  deps.cameraSettings.subscribe(apply);
  deps.renderer.setIdleThrottleEnabled(deps.idleThrottleSettings.get().enabled);
  deps.idleThrottleSettings.subscribe((s) => deps.renderer.setIdleThrottleEnabled(s.enabled));
  // Only the wheel listener is ours — the store subscribers die with the stores' own disposal.
  return {
    dispose: () => deps.stage.removeEventListener("wheel", onWheelZoom),
    lockWheelZoom(isLocked) {
      wheelLocked = isLocked;
    },
  };
}

export function wireInputAnchor(deps: {
  renderer: Pick<Renderer, "onTick" | "getCharacterAnchor">;
  stage: HTMLElement;
  surfaces: Pick<Surfaces, "setInputAnchor">;
}): () => void {
  // Anchor the chat input to the character's feet (follow reframe). Each frame, receive feet screen
  // coordinates, map to an input bottom offset, skip changes below epsilon to reduce var rewrites.
  let lastInputBottom: number | null = null;
  return deps.renderer.onTick(() => {
    const a = readCharacterAnchor(deps.renderer);
    if (!a) {
      if (lastInputBottom !== null) {
        deps.surfaces.setInputAnchor(null);
        lastInputBottom = null;
      }
      return;
    }
    const bottom = inputBottomFromAnchor(a.y, deps.stage.clientHeight || 1, {
      gap: INPUT_FEET_GAP_PX,
      minBottom: INPUT_ANCHOR_MIN_BOTTOM_PX,
    });
    if (lastInputBottom === null || Math.abs(bottom - lastInputBottom) > INPUT_ANCHOR_EPSILON_PX) {
      deps.surfaces.setInputAnchor(bottom);
      lastInputBottom = bottom;
    }
  });
}
