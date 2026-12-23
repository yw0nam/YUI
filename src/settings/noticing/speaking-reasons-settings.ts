/** Each character's speaking reasons under yui.speaking-reasons, with the quiet switch beside them. */

import type { CueLocale } from "../cues/cue-list-settings";
import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";
import { SPEAKING_REASON_SEEDS } from "./speaking-reason-seeds";

export type SpeakingTiming = "now" | "break";
export type SpeakingReadiness = "low" | "normal" | "high";

export interface SpeakingReason {
  id: string;
  label: string;
  applies: string;
  skips: string;
  timing: SpeakingTiming;
  readiness: SpeakingReadiness;
  enabled: boolean;
  by?: "agent";
  until?: string;
  once?: true;
}

export interface SpeakingReasonPatch {
  label?: string;
  applies?: string;
  skips?: string;
  timing?: SpeakingTiming;
  readiness?: SpeakingReadiness;
  enabled?: boolean;
  until?: string | null;
  once?: true | null;
}

export interface SpeakingReasonsSettings {
  quiet: boolean;
  entries: SpeakingReason[];
}

export type SpeakingReasonsStorage = PersistedStorage<SpeakingReasonsSettings>;

export const MAX_SPEAKING_REASONS = 30;

const TIMINGS: readonly SpeakingTiming[] = ["now", "break"];
const READINESSES: readonly SpeakingReadiness[] = ["low", "normal", "high"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isValidSpeakingReason(v: unknown): v is SpeakingReason {
  if (!isPlainObject(v)) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    r.id.length > 0 &&
    typeof r.label === "string" &&
    typeof r.applies === "string" &&
    typeof r.skips === "string" &&
    TIMINGS.includes(r.timing as SpeakingTiming) &&
    READINESSES.includes(r.readiness as SpeakingReadiness) &&
    typeof r.enabled === "boolean" &&
    (r.by === undefined || r.by === "agent") &&
    (r.until === undefined || isValidDate(r.until)) &&
    (r.once === undefined || r.once === true)
  );
}

export function isValidSpeakingReasonList(v: unknown): v is SpeakingReason[] {
  if (!Array.isArray(v) || v.length > MAX_SPEAKING_REASONS) return false;
  const ids = new Set<string>();
  for (const reason of v) {
    if (!isValidSpeakingReason(reason) || ids.has(reason.id)) return false;
    ids.add(reason.id);
  }
  return true;
}

function normalizeReason(r: SpeakingReason): SpeakingReason {
  return {
    id: r.id,
    label: r.label,
    applies: r.applies,
    skips: r.skips,
    timing: r.timing,
    readiness: r.readiness,
    enabled: r.enabled,
    ...(r.by === "agent" ? { by: "agent" as const } : {}),
    ...(r.until !== undefined ? { until: r.until } : {}),
    ...(r.once === true ? { once: true as const } : {}),
  };
}

function sameReason(a: SpeakingReason, b: SpeakingReason): boolean {
  return (
    a.label === b.label &&
    a.applies === b.applies &&
    a.skips === b.skips &&
    a.timing === b.timing &&
    a.readiness === b.readiness &&
    a.enabled === b.enabled &&
    a.until === b.until &&
    a.once === b.once
  );
}

function localDate(ms: number): string {
  const date = new Date(ms);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function defaultSpeakingReasons(locale: CueLocale): SpeakingReasonsSettings {
  return { quiet: false, entries: structuredClone(SPEAKING_REASON_SEEDS[locale]) };
}

export function createSpeakingReasonsSettings(opts?: {
  storage?: SpeakingReasonsStorage;
  locale?: CueLocale;
  now?: () => number;
}) {
  const now = opts?.now ?? Date.now;
  const live = (entries: SpeakingReason[]): SpeakingReason[] => {
    const day = localDate(now());
    return entries.filter((r) => r.until === undefined || r.until >= day);
  };

  const core = createPersistedStore<SpeakingReasonsSettings>({
    storage: opts?.storage,
    defaults: defaultSpeakingReasons(opts?.locale ?? "ko"),
    parse: (v) => {
      if (!isPlainObject(v)) return null;
      const s = v as Record<string, unknown>;
      if (typeof s.quiet !== "boolean" || !isValidSpeakingReasonList(s.entries)) return null;
      return { quiet: s.quiet, entries: live(s.entries.map(normalizeReason)) };
    },
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    clone: (v) => structuredClone(v),
  });

  const prune = (): void => {
    const current = core.current();
    const entries = live(current.entries);
    if (entries.length !== current.entries.length) core.commit({ ...current, entries });
  };

  const commitEntries = (entries: SpeakingReason[]): void => {
    core.commit({ ...core.current(), entries });
  };

  return {
    get(): SpeakingReasonsSettings {
      prune();
      return core.get();
    },
    /** The live state without a copy; a render reads one field from it. */
    current(): Readonly<SpeakingReasonsSettings> {
      prune();
      return core.current();
    },

    /** Gives each row whose text still equals a seed row of any locale the text of `next`'s row of that id. */
    syncLocale(next: CueLocale): void {
      prune();
      const current = core.current();
      const textKey = (r: SpeakingReason): string =>
        JSON.stringify([r.id, r.label, r.applies, r.skips]);
      const nextById = new Map(SPEAKING_REASON_SEEDS[next].map((r) => [r.id, r]));
      const seedText = new Set(
        (Object.keys(SPEAKING_REASON_SEEDS) as CueLocale[]).flatMap((locale) =>
          SPEAKING_REASON_SEEDS[locale].map(textKey),
        ),
      );
      const entries = current.entries.map((r) => {
        const nextReason = nextById.get(r.id);
        return nextReason && seedText.has(textKey(r))
          ? { ...r, label: nextReason.label, applies: nextReason.applies, skips: nextReason.skips }
          : r;
      });
      core.commit({ ...current, entries });
    },

    setQuiet(quiet: boolean): void {
      if (typeof quiet !== "boolean") return;
      core.commit({ ...core.current(), quiet });
    },

    addReason(): SpeakingReason | null {
      prune();
      const current = core.current();
      if (current.entries.length >= MAX_SPEAKING_REASONS) return null;
      const reason: SpeakingReason = {
        id: crypto.randomUUID(),
        label: "",
        applies: "",
        skips: "",
        timing: "break",
        readiness: "normal",
        enabled: false,
      };
      commitEntries([...current.entries, reason]);
      return { ...reason };
    },

    updateReason(id: string, patch: SpeakingReasonPatch): void {
      prune();
      const current = core.current();
      const index = current.entries.findIndex((r) => r.id === id);
      if (index < 0) return;
      const next: SpeakingReason = { ...current.entries[index]! };
      let changed = false;

      for (const field of ["label", "applies", "skips"] as const) {
        const value = patch[field];
        if (typeof value === "string" && value !== next[field]) {
          next[field] = value;
          changed = true;
        }
      }
      if (
        patch.timing !== undefined &&
        TIMINGS.includes(patch.timing) &&
        patch.timing !== next.timing
      ) {
        next.timing = patch.timing;
        changed = true;
      }
      if (
        patch.readiness !== undefined &&
        READINESSES.includes(patch.readiness) &&
        patch.readiness !== next.readiness
      ) {
        next.readiness = patch.readiness;
        changed = true;
      }
      if (
        patch.enabled !== undefined &&
        typeof patch.enabled === "boolean" &&
        patch.enabled !== next.enabled
      ) {
        next.enabled = patch.enabled;
        changed = true;
      }
      if (patch.until !== undefined) {
        if (patch.until === null) {
          if (next.until !== undefined) {
            delete next.until;
            changed = true;
          }
        } else if (isValidDate(patch.until) && patch.until !== next.until) {
          next.until = patch.until;
          changed = true;
        }
      }
      if (patch.once !== undefined) {
        if (patch.once === null) {
          if (next.once !== undefined) {
            delete next.once;
            changed = true;
          }
        } else if (patch.once === true && next.once !== true) {
          next.once = true;
          changed = true;
        }
      }
      if (!changed) return;
      const normalized = normalizeReason(next);
      commitEntries(current.entries.map((r) => (r.id === id ? normalized : r)));
    },

    removeReason(id: string): void {
      prune();
      const current = core.current();
      const entries = current.entries.filter((r) => r.id !== id);
      if (entries.length !== current.entries.length) commitEntries(entries);
    },

    /** Removes a one-use row whose turn spoke; other rows stay. */
    spend(id: string): void {
      prune();
      const current = core.current();
      const row = current.entries.find((r) => r.id === id);
      if (row?.once !== true) return;
      commitEntries(current.entries.filter((r) => r.id !== id));
    },

    replaceReasons(reasons: readonly SpeakingReason[]): void {
      if (!isValidSpeakingReasonList(reasons)) return;
      prune();
      const current = core.current();
      const existing = new Map(current.entries.map((r) => [r.id, r]));
      const entries = live(
        reasons.map((input) => {
          const row = normalizeReason(input);
          const previous = existing.get(row.id);
          if (!previous) return normalizeReason({ ...row, by: "agent" });
          if (sameReason(previous, row)) {
            return previous.by ? normalizeReason({ ...row, by: previous.by }) : row;
          }
          return normalizeReason({ ...row, by: "agent" });
        }),
      );
      core.commit({ ...current, entries });
    },

    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type SpeakingReasonsSettingsStore = ReturnType<typeof createSpeakingReasonsSettings>;

/** localStorage adapter for each character's speaking reasons. */
export function localStorageSpeakingReasonsStorage(
  key = "yui.speaking-reasons",
): SpeakingReasonsStorage {
  return localStorageStore<SpeakingReasonsSettings>(key);
}
