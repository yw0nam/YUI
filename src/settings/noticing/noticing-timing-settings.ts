/**
 * The editable times of Noticing: each 0 keeps its default, or a whole number of its display unit in range.
 */

import {
  createOverrideRecordSettings,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";

export interface NoticingTiming {
  picture_interval_ms: number;
  settle_ms: number;
  away_ms: number;
  break_wait_ms: number;
  response_timeout_ms: number;
}

export type NoticingTimingField = keyof NoticingTiming;

export interface NoticingTimingRange {
  defaultMs: number;
  /** Smallest value in the display unit. */
  min: number;
  /** Largest value in the display unit. */
  max: number;
  unitMs: number;
}

export const NOTICING_TIMING_FIELDS: Record<NoticingTimingField, NoticingTimingRange> = {
  picture_interval_ms: { defaultMs: 180_000, min: 1, max: 60, unitMs: 60_000 },
  settle_ms: { defaultMs: 20_000, min: 5, max: 600, unitMs: 1_000 },
  away_ms: { defaultMs: 300_000, min: 1, max: 60, unitMs: 60_000 },
  break_wait_ms: { defaultMs: 1_800_000, min: 1, max: 240, unitMs: 60_000 },
  response_timeout_ms: { defaultMs: 8_000, min: 3, max: 30, unitMs: 1_000 },
};

export const NOTICING_TIMING_DEFAULTS: NoticingTiming = {
  picture_interval_ms: NOTICING_TIMING_FIELDS.picture_interval_ms.defaultMs,
  settle_ms: NOTICING_TIMING_FIELDS.settle_ms.defaultMs,
  away_ms: NOTICING_TIMING_FIELDS.away_ms.defaultMs,
  break_wait_ms: NOTICING_TIMING_FIELDS.break_wait_ms.defaultMs,
  response_timeout_ms: NOTICING_TIMING_FIELDS.response_timeout_ms.defaultMs,
};

export const NOTICING_TIMING_FIELDS_ORDER: readonly NoticingTimingField[] = [
  "picture_interval_ms",
  "settle_ms",
  "away_ms",
  "break_wait_ms",
  "response_timeout_ms",
];

const EMPTY: NoticingTiming = {
  picture_interval_ms: 0,
  settle_ms: 0,
  away_ms: 0,
  break_wait_ms: 0,
  response_timeout_ms: 0,
};

export type NoticingTimingSettings = NoticingTiming;
export type NoticingTimingStorage = PersistedStorage<NoticingTimingSettings>;

/** The refusal sentence for a value the store does not accept, or null when it accepts it. */
export function noticingTimingRefusal(field: NoticingTimingField, value: unknown): string | null {
  const range = NOTICING_TIMING_FIELDS[field];
  const valid =
    typeof value === "number" &&
    Number.isInteger(value) &&
    (value === 0 ||
      (value >= range.min * range.unitMs &&
        value <= range.max * range.unitMs &&
        value % range.unitMs === 0));
  if (valid) return null;
  const unit = range.unitMs === 60_000 ? "minutes" : "seconds";
  return `privacy.noticing.${field} must be a whole number of ${unit}, ${range.min} to ${range.max}, or 0 for the default`;
}

function acceptNoticingTiming(field: NoticingTimingField, value: unknown): number | undefined {
  if (noticingTimingRefusal(field, value) !== null) return undefined;
  return value as number;
}

/** The five effective times in ms; 0 in an override keeps its default. */
export function noticingTiming(overrides: Partial<NoticingTiming>): NoticingTiming {
  const effective = { ...NOTICING_TIMING_DEFAULTS };
  for (const field of NOTICING_TIMING_FIELDS_ORDER) {
    const value = overrides[field];
    if (value !== undefined && value > 0) effective[field] = value;
  }
  return effective;
}

export function createNoticingTimingSettings(opts?: { storage?: NoticingTimingStorage }) {
  return createOverrideRecordSettings<NoticingTimingSettings>({
    storage: opts?.storage,
    empty: EMPTY,
    accept: (field, value) => acceptNoticingTiming(field, value),
  });
}

export type NoticingTimingSettingsStore = ReturnType<typeof createNoticingTimingSettings>;

/** localStorage adapter for the device-wide noticing timing settings. */
export function localStorageNoticingTimingStorage(
  key = "yui.noticing-timing",
): NoticingTimingStorage {
  return localStorageStore<NoticingTimingSettings>(key);
}
