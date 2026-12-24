/** Each character's speaking reasons under yui.speaking-reasons. */

import type { CueLocale } from "../cues/cue-list-settings";
import { localDay } from "../local-day";
import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";
import { reseedLocale } from "../seeded-locale";
import { SPEAKING_REASON_SEEDS } from "./speaking-reason-seeds";

export type SpeakingTiming = "urgent" | "now" | "break";
export type SpeakingReadiness = "low" | "normal" | "high";

export interface SpeakingReason {
  id: string;
  label: string;
  applies: string;
  skips: string;
  /** What she does about it before she speaks. */
  does: string;
  timing: SpeakingTiming;
  readiness: SpeakingReadiness;
  enabled: boolean;
  by?: "agent";
  until?: string;
  rest_until?: string;
  once?: true;
}

export interface SpeakingReasonPatch {
  label?: string;
  applies?: string;
  skips?: string;
  does?: string;
  timing?: SpeakingTiming;
  readiness?: SpeakingReadiness;
  enabled?: boolean;
  until?: string | null;
  rest_until?: string | null;
  once?: true | null;
}

export interface SpeakingReasonsSettings {
  entries: SpeakingReason[];
}

export type SpeakingReasonsStorage = PersistedStorage<SpeakingReasonsSettings>;

/** Whether a reason has the name and applies text an enabled row needs. */
export function isReasonComplete(reason: Pick<SpeakingReason, "label" | "applies">): boolean {
  return reason.label.trim() !== "" && reason.applies.trim() !== "";
}

export const MAX_SPEAKING_REASONS = 30;
export const MAX_REASON_LABEL = 80;
export const MAX_REASON_TEXT = 500;

const MAX_ID = 64;
const TIMINGS: readonly SpeakingTiming[] = ["urgent", "now", "break"];
const READINESSES: readonly SpeakingReadiness[] = ["low", "normal", "high"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const URGENT_REFUSAL =
  'only the user can set timing "urgent"; keeping a row urgent needs applies, skips and readiness unchanged, and enabled not turned on';

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isValidSpeakingReason(v: unknown): v is SpeakingReason {
  if (!isPlainObject(v)) return false;
  const r = v as Record<string, unknown>;
  const enabled = r.enabled;
  return (
    typeof r.id === "string" &&
    r.id.length > 0 &&
    r.id.length <= MAX_ID &&
    typeof r.label === "string" &&
    r.label.length <= MAX_REASON_LABEL &&
    typeof r.applies === "string" &&
    r.applies.length <= MAX_REASON_TEXT &&
    typeof r.skips === "string" &&
    r.skips.length <= MAX_REASON_TEXT &&
    typeof r.does === "string" &&
    r.does.length <= MAX_REASON_TEXT &&
    TIMINGS.includes(r.timing as SpeakingTiming) &&
    READINESSES.includes(r.readiness as SpeakingReadiness) &&
    typeof enabled === "boolean" &&
    (!enabled || isReasonComplete({ label: r.label as string, applies: r.applies as string })) &&
    (r.by === undefined || r.by === "agent") &&
    (r.until === undefined || isValidDate(r.until)) &&
    (r.rest_until === undefined || isValidDate(r.rest_until)) &&
    (r.once === undefined || r.once === true)
  );
}

function isValidListShape(v: unknown): v is SpeakingReason[] {
  if (!Array.isArray(v) || v.length > MAX_SPEAKING_REASONS) return false;
  const ids = new Set<string>();
  for (const reason of v) {
    if (!isValidSpeakingReason(reason) || ids.has(reason.id)) return false;
    ids.add(reason.id);
  }
  return true;
}

export function isValidSpeakingReasonList(
  v: unknown,
  today = localDay(Date.now()),
): v is SpeakingReason[] {
  if (!isValidListShape(v)) return false;
  return v.every((reason) => reason.until === undefined || reason.until >= today);
}

function normalizeReason(r: SpeakingReason): SpeakingReason {
  return {
    id: r.id,
    label: r.label,
    applies: r.applies,
    skips: r.skips,
    does: r.does,
    timing: r.timing,
    readiness: r.readiness,
    enabled: r.enabled,
    ...(r.by === "agent" ? { by: "agent" as const } : {}),
    ...(r.until !== undefined ? { until: r.until } : {}),
    ...(r.rest_until !== undefined ? { rest_until: r.rest_until } : {}),
    ...(r.once === true ? { once: true as const } : {}),
  };
}

export function sameReason(a: SpeakingReason, b: SpeakingReason): boolean {
  return (
    a.label === b.label &&
    a.applies === b.applies &&
    a.skips === b.skips &&
    a.does === b.does &&
    a.timing === b.timing &&
    a.readiness === b.readiness &&
    a.enabled === b.enabled &&
    a.until === b.until &&
    a.rest_until === b.rest_until &&
    a.once === b.once
  );
}

export function defaultSpeakingReasons(locale: CueLocale): SpeakingReasonsSettings {
  return { entries: structuredClone(SPEAKING_REASON_SEEDS[locale]) };
}

export function createSpeakingReasonsSettings(opts?: {
  storage?: SpeakingReasonsStorage;
  locale?: CueLocale;
  now?: () => number;
}) {
  const now = opts?.now ?? Date.now;
  const live = (entries: SpeakingReason[]): SpeakingReason[] => {
    const day = localDay(now());
    return entries
      .filter((r) => r.until === undefined || r.until >= day)
      .map((r) => {
        if (r.rest_until === undefined || r.rest_until > day) return r;
        const next = { ...r };
        delete next.rest_until;
        return next;
      });
  };

  const core = createPersistedStore<SpeakingReasonsSettings>({
    storage: opts?.storage,
    defaults: defaultSpeakingReasons(opts?.locale ?? "ko"),
    parse: (v) => {
      if (!isPlainObject(v)) return null;
      const entries = (v as Record<string, unknown>).entries;
      if (!isValidListShape(entries)) return null;
      return { entries: live(entries.map(normalizeReason)) };
    },
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    clone: (v) => structuredClone(v),
  });

  /** True for a valid agent list; false when malformed; a sentence when a row may not be urgent. */
  const checkReasons = (value: unknown): true | false | string => {
    if (!isValidSpeakingReasonList(value, localDay(now()))) return false;
    const existing = new Map(live(core.current().entries).map((row) => [row.id, row]));
    for (const row of value) {
      if (row.timing !== "urgent") continue;
      const previous = existing.get(row.id);
      if (
        previous?.timing !== "urgent" ||
        previous.applies !== row.applies ||
        previous.skips !== row.skips ||
        previous.readiness !== row.readiness ||
        (!previous.enabled && row.enabled)
      ) {
        return URGENT_REFUSAL;
      }
    }
    return true;
  };

  return {
    get(): SpeakingReasonsSettings {
      const current = core.get();
      return { ...current, entries: live(current.entries) };
    },
    /** The live state without a copy; a render reads one field from it. */
    current(): Readonly<SpeakingReasonsSettings> {
      const current = core.current();
      const entries = live(current.entries);
      const unchanged =
        entries.length === current.entries.length &&
        entries.every((r, i) => r === current.entries[i]);
      return unchanged ? current : { ...current, entries };
    },

    checkReasons,

    /** Gives each row whose text still equals a seed row of any locale the text of `next`'s row of that id. */
    syncLocale(next: CueLocale): void {
      core.update((current) => ({
        ...current,
        entries: reseedLocale(
          current.entries,
          (Object.keys(SPEAKING_REASON_SEEDS) as CueLocale[]).map(
            (locale) => SPEAKING_REASON_SEEDS[locale],
          ),
          SPEAKING_REASON_SEEDS[next],
          ["label", "applies", "skips", "does"] as const,
        ),
      }));
    },

    addReason(): SpeakingReason | null {
      const box: { reason: SpeakingReason | null } = { reason: null };
      core.update((current) => {
        const entries = live(current.entries);
        if (entries.length >= MAX_SPEAKING_REASONS) return { ...current, entries };
        const reason: SpeakingReason = {
          id: crypto.randomUUID(),
          label: "",
          applies: "",
          skips: "",
          does: "",
          timing: "break",
          readiness: "normal",
          enabled: false,
        };
        box.reason = reason;
        return { ...current, entries: [...entries, reason] };
      });
      return box.reason ? { ...box.reason } : null;
    },

    updateReason(id: string, patch: SpeakingReasonPatch): void {
      core.update((current) => {
        const index = current.entries.findIndex((r) => r.id === id);
        if (index < 0) return current;
        const merged: Record<string, unknown> = { ...current.entries[index]! };
        if (patch.label !== undefined) merged.label = patch.label;
        if (patch.applies !== undefined) merged.applies = patch.applies;
        if (patch.skips !== undefined) merged.skips = patch.skips;
        if (patch.does !== undefined) merged.does = patch.does;
        if (patch.timing !== undefined) merged.timing = patch.timing;
        if (patch.readiness !== undefined) merged.readiness = patch.readiness;
        if (patch.enabled !== undefined) merged.enabled = patch.enabled;
        if (patch.until !== undefined)
          merged.until = patch.until === null ? undefined : patch.until;
        if (patch.rest_until !== undefined)
          merged.rest_until = patch.rest_until === null ? undefined : patch.rest_until;
        if (patch.once !== undefined) merged.once = patch.once === null ? undefined : patch.once;
        if (!isValidSpeakingReason(merged)) return current;
        const next = normalizeReason(merged);
        return {
          ...current,
          entries: current.entries.map((r, i) => (i === index ? next : r)),
        };
      });
    },

    removeReason(id: string): void {
      core.update((current) => {
        const entries = current.entries.filter((r) => r.id !== id);
        return entries.length === current.entries.length ? current : { ...current, entries };
      });
    },

    /** Removes a one-use row whose turn spoke; other rows stay. */
    spend(id: string): void {
      core.update((current) => {
        const row = current.entries.find((r) => r.id === id);
        if (row?.once !== true) return current;
        return { ...current, entries: current.entries.filter((r) => r.id !== id) };
      });
    },

    replaceReasons(reasons: readonly SpeakingReason[]): void {
      if (checkReasons(reasons) !== true) return;
      core.update((current) => {
        const existing = new Map(current.entries.map((r) => [r.id, r]));
        const entries = reasons.map((input) => {
          const row = normalizeReason(input);
          const previous = existing.get(row.id);
          if (!previous) return normalizeReason({ ...row, by: "agent" });
          if (sameReason(previous, row)) return normalizeReason({ ...row, by: previous.by });
          return normalizeReason({ ...row, by: "agent" });
        });
        return { ...current, entries };
      });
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
