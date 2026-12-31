/** Fallback recovery for a motion whose clip fails to load. */

import type { MotionController, ResolvedMotion } from "./motion-controller";

/**
 * Recovery target for an overridden clip that failed to load: the entry's authored clip,
 * played under the failed motion's own policy.
 */
export function resolveDefaultClip(
  controller: MotionController,
  failed: ResolvedMotion,
  defaultPath: string,
): ResolvedMotion | null {
  if (failed.vrma_path === defaultPath) return null;
  const motion = { ...failed, vrma_path: defaultPath };
  // Force-commit, like resolveFallback: the dead clip cannot win on priority.
  controller.commit({ action: "play", motion });
  return motion;
}

/** Recovery target for a clip that failed to load: the motion's fallback (keeping its mirror side), else the upright baseline. */
export function resolveFallback(
  controller: MotionController,
  failedId: string,
  fallbackId?: string,
  mirror?: boolean,
): ResolvedMotion | null {
  const baselineId = controller.baseline();
  if (failedId === baselineId) return null;
  const motion =
    (fallbackId !== undefined ? controller.resolve({ id: fallbackId, mirror }) : null) ??
    controller.resolve({ id: baselineId });
  if (!motion) return null;
  // Force-commit (not request()) so the dead motion's priority can't block the recovery.
  controller.commit({ action: "play", motion });
  return motion;
}
