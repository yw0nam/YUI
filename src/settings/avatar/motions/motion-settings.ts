/** Per-character motion choices: clip overrides, variant switches and agent switches under yui.motion_settings. */
import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../../persisted-store";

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

function stringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

function recordsEqual<T>(
  a: Record<string, T>,
  b: Record<string, T>,
  equal: (left: T, right: T) => boolean,
): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && equal(a[key] as T, b[key] as T))
  );
}

function settingsEqual(a: MotionSettings, b: MotionSettings): boolean {
  return (
    recordsEqual(a.clipOverrides, b.clipOverrides, (left, right) => left === right) &&
    recordsEqual(a.addedVariants, b.addedVariants, stringArraysEqual) &&
    recordsEqual(a.disabledVariants, b.disabledVariants, stringArraysEqual) &&
    stringArraysEqual(a.agentDisabled, b.agentDisabled)
  );
}

function cloneRecord<T>(record: Record<string, T>, copy: (value: T) => T): Record<string, T> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, copy(value)]));
}

function cloneMotionSettings(s: MotionSettings): MotionSettings {
  return {
    clipOverrides: { ...s.clipOverrides },
    addedVariants: cloneRecord(s.addedVariants, (list) => [...list]),
    disabledVariants: cloneRecord(s.disabledVariants, (list) => [...list]),
    agentDisabled: [...s.agentDisabled],
  };
}

function ownList(record: Record<string, string[]>, key: string): string[] {
  return Object.hasOwn(record, key) ? [...(record[key] ?? [])] : [];
}

function updateRecord<T>(
  record: Record<string, T>,
  key: string,
  value: T | null,
): Record<string, T> {
  const entries: Array<[string, T]> = [];
  let found = false;
  for (const [k, v] of Object.entries(record)) {
    if (k !== key) {
      entries.push([k, v]);
      continue;
    }
    found = true;
    if (value !== null) entries.push([key, value]);
  }
  if (!found && value !== null) entries.push([key, value]);
  return Object.fromEntries(entries);
}

export function createMotionSettings(opts?: { storage?: MotionSettingsStorage }) {
  const core = createPersistedStore<MotionSettings>({
    storage: opts?.storage,
    defaults: { clipOverrides: {}, addedVariants: {}, disabledVariants: {}, agentDisabled: [] },
    parse: parseMotionSettings,
    equals: settingsEqual,
    clone: cloneMotionSettings,
  });

  return {
    get: core.get,
    current: core.current as () => Readonly<MotionSettings>,

    setOverride(entryId: string, clipId: string | null): void {
      core.reloadFromStorage();
      const current = core.current();
      const next = cloneMotionSettings(current);
      next.clipOverrides = updateRecord(current.clipOverrides, entryId, clipId);
      core.commit(next);
    },

    addVariant(groupKey: string, clipId: string): void {
      core.reloadFromStorage();
      const current = core.current();
      const added = ownList(current.addedVariants, groupKey);
      const nextAdded = added.includes(clipId) ? added : [...added, clipId];
      const disabled = ownList(current.disabledVariants, groupKey).filter((ref) => ref !== clipId);
      const next = cloneMotionSettings(current);
      next.addedVariants = updateRecord(current.addedVariants, groupKey, nextAdded);
      next.disabledVariants = updateRecord(
        current.disabledVariants,
        groupKey,
        disabled.length > 0 ? disabled : null,
      );
      core.commit(next);
    },

    removeVariant(groupKey: string, clipId: string): void {
      core.reloadFromStorage();
      const current = core.current();
      const added = ownList(current.addedVariants, groupKey).filter((id) => id !== clipId);
      const disabled = ownList(current.disabledVariants, groupKey).filter((ref) => ref !== clipId);
      const next = cloneMotionSettings(current);
      next.addedVariants = updateRecord(
        current.addedVariants,
        groupKey,
        added.length > 0 ? added : null,
      );
      next.disabledVariants = updateRecord(
        current.disabledVariants,
        groupKey,
        disabled.length > 0 ? disabled : null,
      );
      core.commit(next);
    },

    setVariantOn(groupKey: string, ref: string, on: boolean): void {
      core.reloadFromStorage();
      const current = core.current();
      const disabled = ownList(current.disabledVariants, groupKey);
      const nextDisabled = on
        ? disabled.filter((item) => item !== ref)
        : disabled.includes(ref)
          ? [...disabled]
          : [...disabled, ref];
      const next = cloneMotionSettings(current);
      next.disabledVariants = updateRecord(
        current.disabledVariants,
        groupKey,
        nextDisabled.length > 0 ? nextDisabled : null,
      );
      core.commit(next);
    },

    setAgentEnabled(ref: string, on: boolean): void {
      core.reloadFromStorage();
      const current = core.current();
      const nextDisabled = on
        ? current.agentDisabled.filter((id) => id !== ref)
        : current.agentDisabled.includes(ref)
          ? [...current.agentDisabled]
          : [...current.agentDisabled, ref];
      const next = cloneMotionSettings(current);
      next.agentDisabled = nextDisabled;
      core.commit(next);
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
