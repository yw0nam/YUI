/**
 * Where the unified chat window last sat: its outer origin in screen points, written by that
 * window as it is dragged and null until it has been moved. Device-wide.
 */

import { createPersistedStore, localStorageStore, type PersistedStorage } from "../persisted-store";

export interface UnifiedWindowSettings {
  screenX: number | null;
  screenY: number | null;
}

function coord(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function parse(v: unknown): UnifiedWindowSettings | null {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return null;
  const s = v as Record<string, unknown>;
  return { screenX: coord(s.screenX), screenY: coord(s.screenY) };
}

export function createUnifiedWindowSettings(opts?: {
  storage?: PersistedStorage<UnifiedWindowSettings>;
}) {
  const core = createPersistedStore<UnifiedWindowSettings>({
    storage: opts?.storage ?? localStorageStore("yui.unified-window"),
    defaults: { screenX: null, screenY: null },
    parse,
    equals: (a, b) => a.screenX === b.screenX && a.screenY === b.screenY,
  });
  return {
    get: core.get,
    /** Record the window's outer origin in screen points. Ignores a non-finite coordinate. */
    setPosition(x: number, y: number): void {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      core.commit({ screenX: x, screenY: y });
    },
    reloadFromStorage: core.reloadFromStorage,
    dispose: core.dispose,
  };
}
