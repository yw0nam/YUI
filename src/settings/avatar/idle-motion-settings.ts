/**
 * Reactive settings store managing which ambient `idle` variants may play.
 *
 * A localStorage overlay over the read-only `configs/motions.json` catalog, keyed by variant
 * file path — the stable identity of a pool member. Stored as the *disabled* set, so variants
 * added to the catalog later are enabled without a migration.
 *
 * `enabledIdleVariants` is the read path: it clamps the pool's baseline (`vrma_path`) back on
 * whatever storage holds, so the missing-clip fallback always has a variant to recover to.
 */

import type { Closeness, MoodEmotion, MotionRegistryEntry } from "../../contract/types";
import { createPersistedStore, localStorageStore, type PersistedStorage } from "../persisted-store";

export interface IdleMotionSettings {
  /** Variant file paths the user turned off. Paths outside the catalog are ignored on read. */
  disabled: string[];
}

/** The catalog side of the overlay — the `idle` entry of configs/motions.json. */
export type IdleVariantPool = Pick<
  MotionRegistryEntry,
  "vrma_path" | "variants" | "closeness_variants" | "mood_variants"
>;

export type IdleMotionStorage = PersistedStorage<IdleMotionSettings>;

function isValidSettings(v: unknown): v is IdleMotionSettings {
  if (v === null || typeof v !== "object") return false;
  const { disabled } = v as Record<string, unknown>;
  return Array.isArray(disabled) && disabled.every((p) => typeof p === "string");
}

/** The catalog pool at `closeness`: its own list, else the plain variants, else the baseline alone. */
export function idleCatalog(pool: IdleVariantPool, closeness: Closeness): readonly string[] {
  const closenessPool = closeness === "neutral" ? undefined : pool.closeness_variants?.[closeness];
  return closenessPool ?? (pool.variants?.length ? pool.variants : [pool.vrma_path]);
}

/**
 * The variants the idle cycle may pick from, in catalog order: the active Mood's pool while it
 * holds an enabled clip, else the Relation-stage pool at `closeness`. `vrma_path` survives whatever
 * the overlay says, so the Relation-stage pool never empties. A catalog whose `variants` omit
 * `vrma_path` yields it only through the renderer's own empty-pool fallback.
 */
export function enabledIdleVariants(
  pool: IdleVariantPool,
  state: IdleMotionSettings,
  closeness: Closeness,
  mood: MoodEmotion | null,
): readonly string[] {
  const moodPool = mood === null ? undefined : pool.mood_variants?.[mood];
  const enabledMoodPool = moodPool?.filter((path) => !state.disabled.includes(path));
  if (enabledMoodPool?.length) return enabledMoodPool;
  return idleCatalog(pool, closeness).filter(
    (path) => path === pool.vrma_path || !state.disabled.includes(path),
  );
}

export function createIdleMotionSettings(opts?: { storage?: IdleMotionStorage }) {
  const core = createPersistedStore<IdleMotionSettings>({
    storage: opts?.storage,
    defaults: { disabled: [] },
    parse: (v) => (isValidSettings(v) ? { disabled: [...new Set(v.disabled)] } : null),
    equals: (a, b) =>
      a.disabled.length === b.disabled.length && a.disabled.every((p, i) => p === b.disabled[i]),
    clone: (v) => ({ disabled: [...v.disabled] }),
  });

  return {
    get: core.get,
    current: core.current as () => Readonly<IdleMotionSettings>,

    setEnabled(path: string, enabled: boolean): void {
      const { disabled } = core.current();
      if (enabled) {
        core.commit({ disabled: disabled.filter((p) => p !== path) });
      } else if (!disabled.includes(path)) {
        core.commit({ disabled: [...disabled, path] });
      }
    },

    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type IdleMotionSettingsStore = ReturnType<typeof createIdleMotionSettings>;

/** localStorage-backed IdleMotionStorage adapter. Gracefully ignored where localStorage is unavailable. */
export function localStorageIdleMotionStorage(key = "yui.idle_motions"): IdleMotionStorage {
  return localStorageStore<IdleMotionSettings>(key);
}
