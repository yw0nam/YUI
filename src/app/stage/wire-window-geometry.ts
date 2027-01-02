/** Saves the pet window's size and position after the OS drag ends and after a Ctrl+wheel resize, and applies the saved record once at boot, clamped on screen, before the faller places the window. */

import {
  clampToWorkArea,
  monitorAtLogical,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../io/window/geometry/screen-geometry";
import { listScreenMonitors, screenWindow } from "../../io/window/geometry/tauri-frame-window";
import { waitRefit } from "../../io/window/pet/page-refit";
import { createLogger } from "../../logger";
import {
  createWindowGeometrySettings,
  localStorageWindowGeometryStorage,
  type WindowGeometrySettings,
} from "../../settings/panels/window-geometry-settings";
import { isTauri } from "../../tauri-env";

const log = createLogger("wire-window-geometry");

/** The hooks the producers call: a resize's applied bounds and an OS drag release. */
export interface WindowGeometryHooks {
  onResizeApplied(bounds: { x: number; y: number; width: number; height: number }): void;
  onDragReleased(): Promise<void>;
}

/** The store-and-frame core: boot apply plus the two producer hooks. Injectable for tests. */
export function createWindowGeometry(deps: {
  store: WindowGeometrySettings;
  frame: ScreenWindow;
  listMonitors: () => Promise<ScreenMonitor[]>;
}): {
  /** Applies the stored size, then position, once; awaiting it orders the boot placement. */
  apply(): Promise<void>;
  /** A Ctrl+wheel resize landed — the applied screen-point bounds join the store. */
  onResizeApplied(bounds: { x: number; y: number; width: number; height: number }): void;
  /** The OS drag release settled — the live window's position joins the store. */
  onDragReleased(): Promise<void>;
  dispose(): void;
} {
  const { store, frame } = deps;
  let disposed = false;

  async function liveRect(): Promise<{ x: number; y: number; width: number; height: number }> {
    return frame.frame();
  }

  /** The rect clamped into the work area of the monitor holding its center; null when none does. */
  async function clampToScreen(
    x: number,
    y: number,
    width: number,
    height: number,
  ): Promise<{ x: number; y: number } | null> {
    const monitor = monitorAtLogical(await deps.listMonitors(), x + width / 2, y + height / 2);
    if (!monitor) return null;
    const work = monitor.workArea;
    return clampToWorkArea(x, y, width, height, work.x, work.y, work.width, work.height);
  }

  return {
    async apply() {
      if (disposed) return;
      const saved = store.get();
      if (saved.width === undefined || saved.height === undefined) {
        if (saved.x === undefined || saved.y === undefined) return;
        const live = await liveRect();
        if (disposed) return;
        const placed = await clampToScreen(saved.x, saved.y, live.width, live.height);
        if (disposed || !placed) return;
        await frame.moveTo(placed.x, placed.y);
        return;
      }
      const live = await liveRect();
      if (disposed) return;
      const placed = await clampToScreen(
        saved.x ?? live.x,
        saved.y ?? live.y,
        saved.width,
        saved.height,
      );
      if (disposed || !placed) {
        // No monitor holds the restored rect — the size alone applies at the live position.
        await frame.setFrame({
          x: live.x,
          y: live.y,
          width: saved.width,
          height: saved.height,
        });
        await waitRefit(saved.width, saved.height);
        return;
      }
      await frame.setFrame({
        x: placed.x,
        y: placed.y,
        width: saved.width,
        height: saved.height,
      });
      await waitRefit(saved.width, saved.height);
    },
    onResizeApplied(bounds) {
      if (disposed) return;
      store.setBounds(bounds);
    },
    async onDragReleased() {
      if (disposed) return;
      try {
        const { x, y } = await liveRect();
        if (disposed) return;
        store.setPosition({ x, y });
      } catch (err) {
        log.warn("drag_release_save_failed", { degrade: true, error: String(err) });
      }
    },
    dispose() {
      disposed = true;
    },
  };
}

/** The whole wiring: label, store and frame by window label, applied once before placement. */
export async function wireWindowGeometry(deps: {
  register: (teardown: () => void) => void;
}): Promise<WindowGeometryHooks | null> {
  try {
    const frame = isTauri() ? screenWindow() : null;
    if (!frame) return null;
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const store = createWindowGeometrySettings({
      storage: localStorageWindowGeometryStorage(getCurrentWindow().label),
    });
    const wiring = createWindowGeometry({
      store,
      frame,
      listMonitors: listScreenMonitors,
    });
    deps.register(wiring.dispose);
    await wiring.apply();
    return wiring;
  } catch (error) {
    log.warn("window_geometry_degraded", { error: String(error) });
    return null;
  }
}
