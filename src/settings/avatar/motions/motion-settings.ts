/** Per-character motion choices: clip overrides, variant switches and agent switches under yui.motion_settings. */
import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../../persisted-store";
import { ownList } from "./motion-catalog";

export interface MotionSettings {
  clipOverrides: Record<string, string>;
  addedVariants: Record<string, string[]>;
  disabledVariants: Record<string, string[]>;
  agentDisabled: string[];
}

export type MotionSettingsStorage = PersistedStorage<MotionSettings>;

function parseStringRecord(v: unknown): Record<string, string> | null {
  if (!isPlainObject(v)) return null;
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(v as Record<string, unknown>)) {
    if (typeof value !== "string") return null;
    entries.push([key, value]);
  }
  return Object.fromEntries(entries);
}

function parseStringArrayRecord(v: unknown): Record<string, string[]> | null {
  if (!isPlainObject(v)) return null;
  const entries: Array<[string, string[]]> = [];
  for (const [key, value] of Object.entries(v as Record<string, unknown>)) {
    if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) return null;
    entries.push([key, [...new Set(value)]]);
  }
  return Object.fromEntries(entries);
}

function parseStringArray(v: unknown): string[] | null {
  if (!Array.isArray(v) || !v.every((item) => typeof item === "string")) return null;
  return [...new Set(v)];
}

function parseMotionSettings(v: unknown): MotionSettings | null {
  if (!isPlainObject(v)) return null;
  const raw = v as Record<string, unknown>;
  const clipOverrides = parseStringRecord(raw.clipOverrides);
  const addedVariants = parseStringArrayRecord(raw.addedVariants);
  const disabledVariants = parseStringArrayRecord(raw.disabledVariants);
  const agentDisabled = parseStringArray(raw.agentDisabled);
  if (!clipOverrides || !addedVariants || !disabledVariants || !agentDisabled) return null;
  return { clipOverrides, addedVariants, disabledVariants, agentDisabled };
}

export function createMotionSettings(opts?: { storage?: MotionSettingsStorage }) {
  const core = createPersistedStore<MotionSettings>({
    storage: opts?.storage,
    defaults: { clipOverrides: {}, addedVariants: {}, disabledVariants: {}, agentDisabled: [] },
    parse: parseMotionSettings,
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    clone: structuredClone,
  });

  return {
    get: core.get,
    current: core.current as () => Readonly<MotionSettings>,

    setOverride(entryId: string, clipId: string | null): void {
      core.update((current) => {
        if (clipId !== null) {
          return { ...current, clipOverrides: { ...current.clipOverrides, [entryId]: clipId } };
        }
        const clipOverrides = { ...current.clipOverrides };
        delete clipOverrides[entryId];
        return { ...current, clipOverrides };
      });
    },

    addVariant(groupKey: string, clipId: string): void {
      core.update((current) => {
        const added = ownList(current.addedVariants, groupKey);
        if (added.includes(clipId)) return current;
        return {
          ...current,
          addedVariants: { ...current.addedVariants, [groupKey]: [...added, clipId] },
        };
      });
    },

    removeVariant(groupKey: string, clipId: string): void {
      core.update((current) => {
        const added = ownList(current.addedVariants, groupKey).filter((id) => id !== clipId);
        const addedVariants = { ...current.addedVariants };
        if (added.length > 0) addedVariants[groupKey] = added;
        else delete addedVariants[groupKey];
        const disabled = ownList(current.disabledVariants, groupKey).filter(
          (ref) => ref !== clipId,
        );
        const disabledVariants = { ...current.disabledVariants };
        if (disabled.length > 0) disabledVariants[groupKey] = disabled;
        else delete disabledVariants[groupKey];
        return { ...current, addedVariants, disabledVariants };
      });
    },

    setVariantOn(groupKey: string, ref: string, on: boolean): void {
      core.update((current) => {
        const disabled = ownList(current.disabledVariants, groupKey);
        const next = on
          ? disabled.filter((item) => item !== ref)
          : disabled.includes(ref)
            ? disabled
            : [...disabled, ref];
        const disabledVariants = { ...current.disabledVariants };
        if (next.length > 0) disabledVariants[groupKey] = next;
        else delete disabledVariants[groupKey];
        return { ...current, disabledVariants };
      });
    },

    setAgentEnabled(ref: string, on: boolean): void {
      core.update((current) => {
        const next = on
          ? current.agentDisabled.filter((id) => id !== ref)
          : current.agentDisabled.includes(ref)
            ? current.agentDisabled
            : [...current.agentDisabled, ref];
        return { ...current, agentDisabled: next };
      });
    },

    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type MotionSettingsStore = ReturnType<typeof createMotionSettings>;

/** localStorage-backed MotionSettingsStorage adapter. Gracefully ignored where localStorage is unavailable. */
export function localStorageMotionSettingsStorage(
  key = "yui.motion_settings",
): MotionSettingsStorage {
  return localStorageStore<MotionSettings>(key);
}
