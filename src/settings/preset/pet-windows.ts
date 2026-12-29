/** Desired pet windows and per-window live keys keep preset edits behind running-window guards. */

import { createPersistedStore, localStorageStore, type PersistedStorage } from "../persisted-store";
import type { PresetEntry } from "./active-preset";
import { readActivePresetId, readPresetList, readPresetName } from "./active-preset";

export const PET_WINDOWS_KEY = "yui.windows";
export const LIVE_KEY_PREFIX = "yui.live-window.";
/** Most presets open at once, main's included. */
export const OPEN_PRESET_CAP = 4;
export type PresetWindowKind = "pet" | "settings" | "message" | "ask" | "artifact" | "letters";
export const windowLabel = (kind: PresetWindowKind, id: string): string => `${kind}-${id}`;
export const liveKey = (label: string): string => `${LIVE_KEY_PREFIX}${label}`;
export function isWindowLive(label: string): boolean {
  return globalThis.localStorage?.getItem(liveKey(label)) === "1";
}
export function isPresetWindowLive(id: string): boolean {
  return (["pet", "settings", "message"] as const).some((kind) =>
    isWindowLive(windowLabel(kind, id)),
  );
}
/** A preset is open while a pet window is wanted for it or any of its windows is live. */
export function isPresetOpen(openPetWindowIds: readonly string[], id: string): boolean {
  return openPetWindowIds.includes(id) || isPresetWindowLive(id);
}
/** A character's window state: main's active preset, another preset with an open window, or off. */
export type CharacterWindowState = "main" | "open" | "off";
/** `id`'s window state against main's active preset and the open-pet-window list. */
export function characterWindowState(
  id: string,
  activePresetId: string,
  openPetWindowIds: readonly string[],
): CharacterWindowState {
  if (id === activePresetId) return "main";
  return isPresetOpen(openPetWindowIds, id) ? "open" : "off";
}
/** Whether `id` currently has an open pet window (main's active preset or an open bound pet window). */
export function isCharacterWindowOpen(
  id: string,
  activePresetId: string,
  openPetWindowIds: readonly string[],
): boolean {
  return characterWindowState(id, activePresetId, openPetWindowIds) !== "off";
}
export function setWindowLive(label: string): void {
  globalThis.localStorage?.setItem(liveKey(label), "1");
}
export function clearWindowLive(label: string): void {
  globalThis.localStorage?.removeItem(liveKey(label));
}
export function clearStaleLiveKeys(existingLabels: string[]): void {
  const storage = globalThis.localStorage;
  if (!storage) return;
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (
      key?.startsWith(LIVE_KEY_PREFIX) &&
      !existingLabels.includes(key.slice(LIVE_KEY_PREFIX.length))
    )
      storage.removeItem(key);
  }
}
function parse(v: unknown): { open: string[] } | null {
  if (!v || typeof v !== "object" || !Array.isArray((v as { open?: unknown }).open)) return null;
  return {
    open: [
      ...new Set(
        (v as { open: unknown[] }).open.filter(
          (id): id is string => typeof id === "string" && !!id,
        ),
      ),
    ],
  };
}
export function readOpenPetWindowIds(): string[] {
  try {
    return (
      parse(JSON.parse(globalThis.localStorage?.getItem(PET_WINDOWS_KEY) ?? "null"))?.open ?? []
    );
  } catch {
    return [];
  }
}
/** Main's active preset and every preset with an open pet window, each once. */
export function readOpenPresetIds(): string[] {
  return [...new Set([readActivePresetId(), ...readOpenPetWindowIds()])];
}
/** `readOpenPresetIds`, each with its registry entry (thumbnail included); an unlisted id is named by itself. */
export function readOpenPresets(): PresetEntry[] {
  const list = readPresetList();
  return readOpenPresetIds().map(
    (id) => list.find((e) => e.id === id) ?? { id, name: readPresetName(id) },
  );
}
/** `readOpenPresetIds` but `exceptId`, each with its registry name. */
export function readOpenPresetEntries(exceptId: string): PresetEntry[] {
  return readOpenPresetIds()
    .filter((id) => id !== exceptId)
    .map((id) => ({ id, name: readPresetName(id) }));
}
export function createPetWindows(deps?: { storage?: PersistedStorage<{ open: string[] }> }) {
  const core = createPersistedStore({
    storage: deps?.storage ?? localStorageStore<{ open: string[] }>(PET_WINDOWS_KEY),
    defaults: { open: [] as string[] },
    parse,
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    clone: (v) => ({ open: [...v.open] }),
  });
  const subscribers = new Set<(ids: string[]) => void>();
  const notify = () => {
    for (const cb of subscribers) cb([...core.get().open]);
  };
  core.subscribe(notify);
  function edit(fn: (ids: string[]) => string[]): void {
    core.reloadFromStorage();
    core.commit({ open: fn(core.get().open) });
  }
  return {
    get: () => core.get().open,
    /** False, with nothing written, when `OPEN_PRESET_CAP` presets are already open without `id`. */
    open: (id: string): boolean => {
      let opened = true;
      edit((ids) => {
        const openIds = new Set([readActivePresetId(), ...ids]);
        if (!id || openIds.has(id)) return ids;
        if (openIds.size >= OPEN_PRESET_CAP) {
          opened = false;
          return ids;
        }
        return [...ids, id];
      });
      return opened;
    },
    close: (id: string) => edit((ids) => ids.filter((v) => v !== id)),
    prune: (listed: string[]) => edit((ids) => ids.filter((id) => listed.includes(id))),
    reloadFromStorage: core.reloadFromStorage,
    invalidate: notify,
    subscribe: (cb: (ids: string[]) => void) => {
      subscribers.add(cb);
      return () => {
        subscribers.delete(cb);
      };
    },
    dispose: () => {
      subscribers.clear();
      core.dispose();
    },
  };
}
export type PetWindows = ReturnType<typeof createPetWindows>;
