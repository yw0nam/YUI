/** Faller start, the fall switch, and landing events. */
import type { FallConfig, GestureCuesConfig } from "../../../config/validators/avatar/types";
import type { WindowRect } from "../../../contract";
import type { EventBus } from "../../../dispatcher/core/event-bus";
import type { ReadFootprint } from "../../../io/window/geometry/footprint";
import { listScreenMonitors } from "../../../io/window/geometry/tauri-frame-window";
import type { Logger } from "../../../logger";
import type { Renderer } from "../../../renderer";
import { isTauri } from "../../../tauri-env";
import type { createHolds } from "../hold/holds";
import type { TravelFrameHandle } from "../travel/wire-travel-frame";
import { createFaller, type DropOptions, type Faller, type LandingSurface } from "./faller";

/**
 * Falling. Tauri-only — a fall moves the OS window, so in a plain browser (Vite dev) this is
 * skipped and bootstrap continues. The returned handle triggers a fall from the drag-release
 * miss, cancels a running one for the user, and owns teardown.
 */
export function wireFaller(deps: {
  bus: EventBus;
  renderer: Renderer;
  footprint: ReadFootprint;
  travelFrame: Pick<TravelFrameHandle, "getWindow" | "ready">;
  /** The user's fall switch. Off leaves a mid-air character where she hangs. */
  isEnabled: () => boolean;
  getFallConfig: () => FallConfig;
  /** The walker's grounded tolerance — the same floor line decides "already down". */
  getFloorTolerancePx: () => number;
  getGestureCues: () => GestureCuesConfig;
  /** Keep the hit-test cursor mapping accurate while the window translates. */
  setHitTestMoving: (moving: boolean) => void;
  /** She came down on a foreign window top — the perch loop takes it from there. */
  onWindowLand: (target: WindowRect) => void;
  /** Who holds her still, and when each lets go. */
  holds: Pick<ReturnType<typeof createHolds>, "held" | "onReleased">;
  /** The caller places her itself at boot (the entrance walk), so the loop must not. */
  skipInitialPlace?: boolean;
  log: Logger;
  createFaller?: typeof createFaller;
}): {
  drop(opts?: DropOptions): Promise<void>;
  /** Ends a running drop; `by` a hold, a cut boot placement is made up for once she is let go. */
  cancel(by?: "hold"): void;
  dispose(): void;
} {
  const { bus, renderer, log } = deps;
  let faller: Faller | null = null;
  let disposed = false;
  // The boot placement is owed until she stands: a hold that cuts it short keeps the debt, any other mover clears it.
  let placementOwed = false;
  let cutByHold = false;
  let offTick: (() => void) | null = null;
  const stopTicks = (): void => {
    offTick?.();
    offTick = null;
  };
  const placeAtBoot = async (): Promise<void> => {
    placementOwed = true;
    cutByHold = false;
    const placed = await faller?.drop({ place: true });
    if (placed || !cutByHold) placementOwed = false;
    else placeOnceLetGo();
  };
  /** The renderer refits to a resized page after the first frame, so her feet are read on the second. */
  function placeOnceLetGo(): void {
    if (disposed || !placementOwed || deps.holds.held() || offTick) return;
    let ticks = 0;
    offTick = renderer.onTick(() => {
      ticks += 1;
      if (ticks < 2) return;
      stopTicks();
      if (placementOwed && !deps.holds.held()) void placeAtBoot();
    });
  }
  const offReleased = deps.holds.onReleased(placeOnceLetGo);
  const ready = isTauri()
    ? (async () => {
        const { invoke } = await import("@tauri-apps/api/core");
        await deps.travelFrame.ready;
        if (disposed) return;
        faller = (deps.createFaller ?? createFaller)({
          renderer,
          getWindow: deps.travelFrame.getWindow,
          footprint: deps.footprint,
          listMonitors: listScreenMonitors,
          listWindows: () => invoke("list_windows") as Promise<WindowRect[]>,
          getConfig: deps.getFallConfig,
          getFloorTolerancePx: deps.getFloorTolerancePx,
          onStart: () => {
            deps.setHitTestMoving(true);
            bus.push({
              source: "os_event_watcher",
              event_name: "avatar.fall_start",
              ts: Date.now(),
            });
          },
          onEnd: () => {
            deps.setHitTestMoving(false);
            bus.push({
              source: "os_event_watcher",
              event_name: "avatar.fall_end",
              ts: Date.now(),
            });
          },
          onLand: ({ heightPx, surface, fell }) => {
            const target = surface.kind === "window" ? surface.target : null;
            // A snap is a placement rather than a fall: it hands the seat over and says nothing.
            if (fell) {
              bus.push({
                source: "os_event_watcher",
                event_name: "user.fall_land",
                ts: Date.now(),
                payload: {
                  height_px: Math.round(heightPx),
                  landed_on: surface.kind,
                  app: target?.ownerName ?? null,
                  window_title: target?.name ?? null,
                },
              });
            }
            if (target) deps.onWindowLand(target);
          },
          onCue: (heightPx: number, byUser: boolean, surface: LandingSurface) => {
            const cue = deps.getGestureCues().dropped;
            const target = surface.kind === "window" ? surface.target : null;
            bus.push({
              source: "os_event_watcher",
              event_name: "proactive.dropped",
              ts: Date.now(),
              payload: {
                cue_id: "dropped",
                label: cue.label,
                ...(cue.context !== undefined ? { context: cue.context } : {}),
                height_px: Math.round(heightPx),
                by_user: byUser,
                landed_on: surface.kind,
                app: target?.ownerName ?? null,
                window_title: target?.name ?? null,
              },
            });
          },
        });
        // Placement is not a user-controlled fall; boot applied the saved position before this.
        if (!deps.skipInitialPlace) await placeAtBoot();
      })().catch((err) => log.warn("faller_start_failed", { degrade: true, error: String(err) }))
    : Promise.resolve();
  const handle = {
    drop: async (opts?: DropOptions) => {
      // A drop that arrives before the loop is built is placed once it is, never dropped.
      if (!faller) await ready;
      if (opts?.place || deps.isEnabled()) await faller?.drop(opts);
    },
    cancel: (by?: "hold") => {
      if (by === "hold") cutByHold = true;
      else placementOwed = false;
      faller?.cancel();
    },
    dispose: () => {
      disposed = true;
      offReleased();
      stopTicks();
      faller?.stop();
    },
  };
  return handle;
}
