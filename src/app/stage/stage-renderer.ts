/** The renderer on the stage with its persisted camera and idle throttle, plus Tier 1 liveliness, for the pet window. */
import { invoke } from "@tauri-apps/api/core";
import { createTier1Engine, type Tier1Engine } from "../../ambient/liveliness/tier1";
import { createFeedPublisher } from "../../io/xr-feed/publisher";
import { createRendererTee } from "../../io/xr-feed/renderer-tee";
import { createLogger } from "../../logger";
import { createRenderer, type Renderer } from "../../renderer";
import type { SettingsStores } from "../../settings/settings-stores";
import { isTauri } from "../../tauri-env";
import { wireCamera } from "./wire-pet-stage";

const log = createLogger("viewer-feed");

/** The renderer on the stage, its persisted camera and idle throttle, and the Tier 1 liveliness. */
export function createStageRenderer(deps: {
  stage: HTMLElement;
  settings: Pick<SettingsStores, "cameraSettings" | "idleThrottleSettings">;
  boundId: string | null;
  register: (dispose: () => void) => void;
}): {
  renderer: Renderer;
  ambient: Tier1Engine;
  /** Ignores the plain wheel's zoom while `isLocked` holds. */
  lockWheelZoom(isLocked: () => boolean): void;
} {
  const plain = createRenderer({ mount: deps.stage });
  // Main window only: the XR viewer follows its speech and expression calls.
  const renderer =
    deps.boundId === null && isTauri()
      ? createRendererTee(plain, createFeedPublisher({ invoke, log }))
      : plain;
  const camera = wireCamera({
    stage: deps.stage,
    renderer,
    cameraSettings: deps.settings.cameraSettings,
    idleThrottleSettings: deps.settings.idleThrottleSettings,
  });
  deps.register(camera.dispose);
  // Tier 1 ambient: backend-independent, always on. tick fires after VRM loads, so
  // starting before loadVRM is safe (frames without VRM are no-op).
  const ambient = createTier1Engine(renderer);
  ambient.start();
  deps.register(() => renderer.dispose());
  deps.register(() => ambient.stop());
  return { renderer, ambient, lockWheelZoom: camera.lockWheelZoom };
}
