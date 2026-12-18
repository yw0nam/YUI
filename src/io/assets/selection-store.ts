/**
 * Generic reactive selection store shared by VRM and speaker selection.
 * Owns the currently selected option: holds the state, persists an override id,
 * and resolves the active option. It does not perform any renderer/registry work.
 */

import { resolvePresetKey } from "../../settings/preset/active-preset";

/** Why the active option or listed options changed — foreground by the subscriber, ignored by others. */
export type SelectionChangeCause = "select" | "reload" | "manifest" | "owner" | "options";

/** The override is the stored id string, or null (no override). */
export interface SelectionOverrideStorage {
  load(): string | null;
  save(id: string | null): void;
}

/** Persistence adapter for the list of imported source:"user" options. */
export interface UserOptionStorage<T> {
  load(): T[];
  save(list: T[]): void;
}

/** Minimal shape a domain's option type must satisfy. */
interface SelectionOption {
  id: string;
  label?: string;
  source?: string;
}

/** Coerce an override candidate into a safe shape (non-empty string or null). */
function coerceOverride(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

export function createSelectionStore<T extends SelectionOption>(opts: {
  available?: T[];
  defaultValue: string;
  storage?: SelectionOverrideStorage;
  userStorage?: UserOptionStorage<T>;
  /** Synthesizes a single-entry manifest from defaultValue, used when `available` is empty. */
  synthesize: (defaultValue: string) => T;
  /** Coerces a single imported option into a safe source:"user" T (null if incomplete). */
  coerceUser: (v: unknown) => T | null;
  /** Whether an option matches the manifest default (resolve()'s second-priority match). */
  isDefault: (option: T, defaultValue: string) => boolean;
  /** Field naming a user option's owner; only the active owner's user options are listed. */
  ownerKeys?: readonly (keyof T & string)[];
  /** The active owner until setOwner moves it. */
  owner?: Partial<T>;
}) {
  const { storage, userStorage, synthesize, coerceUser, isDefault, ownerKeys } = opts;
  let owner = opts.owner;

  // The manifest (options + defaultValue) is mutable since setManifest can update it.
  // When available is missing or empty, synthesize a single entry from fallback — UNLESS fallback
  // is also empty, in which case there is genuinely nothing to synthesize from and list() is empty
  // (e.g. a server-listed voice domain with zero registered voices and no configured default).
  function normalize(available: T[] | undefined, fallback: string): T[] {
    if (available && available.length > 0) return available.map((o) => ({ ...o }));
    return fallback.length > 0 ? [synthesize(fallback)] : [];
  }

  let defaultValue = opts.defaultValue;
  let bundled: T[] = normalize(opts.available, defaultValue);

  // Imported user options — discard entries colliding with bundled ids (bundled wins).
  function isBundledId(id: string): boolean {
    return bundled.some((o) => o.id === id);
  }
  let userOptions: T[] = [];
  let unavailableUserIds = new Set<string>();

  // Two options share an owner when every owner key matches; no owner keys means one shared owner.
  function sameOwner(a: Partial<T>, b: Partial<T>): boolean {
    return ownerKeys === undefined || ownerKeys.every((k) => a[k] === b[k]);
  }

  // Another owner's user options stay stored but are neither listed nor resolvable.
  function isListedUser(option: T): boolean {
    return sameOwner(option, owner ?? {});
  }

  // Storage is the source of truth: the coerced stored list replaces the in-memory user options.
  function loadUserOptions(): void {
    if (!userStorage) return;
    let persisted: T[];
    try {
      persisted = userStorage.load();
    } catch {
      return; // Preserve existing user options on storage error
    }
    const loaded: T[] = [];
    for (const raw of persisted) {
      const opt = coerceUser(raw);
      if (!opt || (isListedUser(opt) && isBundledId(opt.id))) continue;
      const idx = loaded.findIndex((u) => u.id === opt.id);
      if (idx >= 0) loaded[idx] = opt;
      else loaded.push(opt);
    }
    userOptions = loaded;
  }
  loadUserOptions();

  // Full list of candidates to resolve: user entries after bundled (no duplicate ids).
  function options(): T[] {
    return [
      ...bundled,
      ...userOptions.filter((option) => isListedUser(option) && !unavailableUserIds.has(option.id)),
    ];
  }

  function hasId(id: string): boolean {
    return options().some((o) => o.id === id);
  }

  // An override survives while it names a listed option or another owner's user option, so the
  // owner's return restores it.
  function keepsOverride(id: string): boolean {
    return hasId(id) || userOptions.some((u) => u.id === id);
  }

  // Load stored override, treat stale/removed ids as absent.
  let override: string | null = null;
  if (storage) {
    try {
      const loaded = coerceOverride(storage.load());
      if (loaded !== null) override = loaded;
    } catch {
      // Fall back to no override on storage error
    }
  }

  // Resolution priority: (1) override (present in list) > (2) default match > (3) list[0] >
  // (4) a transient synthesize(defaultValue) when options() is genuinely empty (nothing to select —
  // never persisted into bundled/userOptions, so list() stays empty; callers see a stable T instead
  // of dereferencing an empty array).
  function resolve(): T {
    const all = options();
    if (override !== null) {
      const o = all.find((x) => x.id === override);
      if (o) return o;
    }
    const defaultMatch = all.find((x) => isDefault(x, defaultValue));
    if (defaultMatch) return defaultMatch;
    return all.length > 0 ? all[0] : synthesize(defaultValue);
  }

  const subscribers = new Set<(active: T, cause: SelectionChangeCause) => void>();

  function notify(cause: SelectionChangeCause): void {
    const copy = { ...resolve() };
    for (const cb of subscribers) cb(copy, cause);
  }

  function persistUser(): void {
    userStorage?.save(userOptions.map((o) => ({ ...o })));
  }

  return {
    list(): T[] {
      return options().map((o) => ({ ...o }));
    },

    /** Every imported user option, of every owner. */
    listUser(): T[] {
      return userOptions.map((o) => ({ ...o }));
    },

    /** Add/update imported user option. Reject bundled id collisions; force source to "user".
     *  An option naming no owner belongs to the active one, and an id another owner holds is refused. */
    addUserOption(opt: T): void {
      loadUserOptions();
      const next = { ...opt, source: "user" } as T;
      if (ownerKeys !== undefined) {
        if (ownerKeys.every((k) => next[k] === undefined)) {
          for (const k of ownerKeys) {
            const value = owner?.[k];
            if (value !== undefined) (next as Record<string, unknown>)[k] = value;
          }
        }
        if (userOptions.some((u) => u.id === next.id && !sameOwner(u, next))) return;
      }
      if (isListedUser(next)) {
        if (isBundledId(next.id)) return;
        unavailableUserIds.delete(next.id);
      }
      const idx = userOptions.findIndex((o) => o.id === next.id);
      if (idx >= 0) userOptions[idx] = next;
      else userOptions.push(next);
      persistUser();
      // Content behind the active id can change without the id itself changing (e.g. a re-import
      // over the currently-selected name) — select()'s id-unchanged no-op would otherwise swallow it.
      if (resolve().id === next.id) notify("options");
    },

    /** Remove user option. If currently selected, fall back to default resolution + notify. */
    removeUserOption(id: string): void {
      loadUserOptions();
      const idx = userOptions.findIndex((o) => o.id === id);
      if (idx < 0) return;
      const wasActive = resolve().id === id;
      userOptions.splice(idx, 1);
      persistUser();
      if (!wasActive) return;
      override = null;
      storage?.save(null);
      notify("options");
    },

    /** Remove bundled option (e.g. a server-side voice just deleted). If active, fall back to default resolution + notify. Unknown/user id is no-op. */
    removeBundledOption(id: string): void {
      const idx = bundled.findIndex((o) => o.id === id);
      if (idx < 0) return;
      const wasActive = resolve().id === id;
      bundled.splice(idx, 1);
      if (!wasActive) return;
      override = null;
      storage?.save(null);
      notify("options");
    },

    /** Update user option label + persist + notify (if active). Unknown/bundled id or empty label is no-op. */
    renameUserOption(id: string, label: string): void {
      loadUserOptions();
      const trimmed = label.trim();
      if (trimmed.length === 0) return;
      const opt = userOptions.find((o) => o.id === id);
      if (!opt || opt.label === trimmed) return;
      opt.label = trimmed;
      persistUser();
      if (resolve().id === id) notify("options");
    },

    getActive(): T {
      return { ...resolve() };
    },

    getActiveId(): string {
      return resolve().id;
    },

    select(id: string): void {
      if (!hasId(id)) return; // Unknown id — prevent garbage persist
      if (resolve().id === id) return; // No-op if already active
      override = id;
      storage?.save(id);
      notify("select");
    },

    /** Saves `id` as the user's pick even while it is the resolved option, so a later list change keeps it. */
    pin(id: string): void {
      if (!hasId(id) || override === id) return;
      const changed = resolve().id !== id;
      override = id;
      storage?.save(id);
      if (changed) notify("select");
    },

    /** Moves the active owner: its user options are listed and resolvable, every other owner's are
     *  not — a list change even when the active id stays put, so it always notifies. */
    setOwner(next: Partial<T>): void {
      if (sameOwner(next, owner ?? {})) return;
      owner = next;
      notify("owner");
    },

    // Config hot-reload: replace manifest + default. Preserve user override, but
    // fall back to default resolution if absent in new manifest. Notify only if active id actually changes.
    setManifest(next: {
      available?: T[];
      defaultValue: string;
      unavailableUserIds?: string[];
    }): void {
      const before = resolve().id;
      const missing = new Set(next.unavailableUserIds);
      const availabilityChanged =
        missing.size !== unavailableUserIds.size ||
        [...missing].some((id) => !unavailableUserIds.has(id));
      unavailableUserIds = missing;
      defaultValue = next.defaultValue;
      bundled = normalize(next.available, defaultValue);
      // Drop listed user options colliding with new bundled ids (bundled wins).
      userOptions = userOptions.filter((u) => !(isListedUser(u) && isBundledId(u.id)));
      if (override !== null && !keepsOverride(override)) override = null;
      if (resolve().id === before && !availabilityChanged) return;
      notify("manifest");
    },

    // Re-reads what another window stored; notifies when the resolved id or the listed options change.
    reloadFromStorage(): void {
      const before = resolve().id;
      const listedBefore = userOptions.filter(isListedUser);
      loadUserOptions();
      if (storage) {
        try {
          override = coerceOverride(storage.load());
        } catch {
          // Keep the current override on storage error.
        }
      }
      const listedAfter = userOptions.filter(isListedUser);
      const listedChanged =
        listedBefore.length !== listedAfter.length ||
        listedBefore.some((u, i) => u.id !== listedAfter[i].id || u.label !== listedAfter[i].label);
      if (resolve().id === before && !listedChanged) return;
      notify("reload");
    },

    subscribe(cb: (active: T, cause: SelectionChangeCause) => void): () => void {
      subscribers.add(cb);
      return () => subscribers.delete(cb);
    },

    dispose(): void {
      subscribers.clear();
    },
  };
}

/** localStorage-based SelectionOverrideStorage adapter; gracefully ignored when localStorage is unavailable. */
export function localStorageOverrideStorage(storageKey: string): SelectionOverrideStorage {
  const key = resolvePresetKey(storageKey);
  return {
    load() {
      try {
        return globalThis.localStorage?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    save(id) {
      try {
        if (id === null) globalThis.localStorage?.removeItem(key);
        else globalThis.localStorage?.setItem(key, id);
      } catch {
        // No-op when localStorage is unavailable
      }
    },
  };
}

/** localStorage-based UserOptionStorage adapter (imported options list as JSON). Malformed entries dropped; an unreadable stored value throws. */
export function localStorageUserOptionStorage<T>(
  key: string,
  coerceUser: (v: unknown) => T | null,
): UserOptionStorage<T> {
  return {
    load() {
      const raw = globalThis.localStorage?.getItem(key);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw); // Uncaught: an unreadable stored value makes the caller keep its in-memory list.
      if (!Array.isArray(parsed))
        throw new Error(`Stored user option list at ${key} is not an array`);
      return parsed.map((v) => coerceUser(v)).filter((o): o is T => o !== null);
    },
    save(list) {
      try {
        globalThis.localStorage?.setItem(key, JSON.stringify(list));
      } catch {
        // No-op when localStorage is unavailable
      }
    },
  };
}
