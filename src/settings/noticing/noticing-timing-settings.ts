/**
 * The editable times of Noticing: each 0 keeps its default, or a whole number of its display unit in range.
 */

import {
  createOverrideRecordSettings,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";

export const NOTICING_TIMING_FIELDS = [
  {
    field: "picture_interval_ms",
    labelKey: "noticing.timing_picture_interval",
    defaultMs: 180_000,
    min: 1,
    max: 60,
    unitMs: 60_000,
  },
  {
    field: "settle_ms",
    labelKey: "noticing.timing_settle",
    defaultMs: 20_000,
    min: 5,
    max: 600,
    unitMs: 1_000,
  },
  {
    field: "away_ms",
    labelKey: "noticing.timing_away",
    defaultMs: 300_000,
    min: 1,
    max: 60,
    unitMs: 60_000,
  },
  {
    field: "break_wait_ms",
    labelKey: "noticing.timing_break_wait",
    defaultMs: 1_800_000,
    min: 1,
    max: 240,
    unitMs: 60_000,
  },
  {
    field: "response_timeout_ms",
    labelKey: "noticing.timing_response_timeout",
    defaultMs: 8_000,
    min: 3,
    max: 30,
    unitMs: 1_000,
  },
] as const;

export type NoticingTimingField = (typeof NOTICING_TIMING_FIELDS)[number]["field"];
export type NoticingTiming = Record<NoticingTimingField, number>;
export type NoticingTimingFieldSpec = (typeof NOTICING_TIMING_FIELDS)[number];

export const NOTICING_TIMING_DEFAULTS = Object.fromEntries(
  NOTICING_TIMING_FIELDS.map(({ field, defaultMs }) => [field, defaultMs]),
) as NoticingTiming;

const EMPTY = Object.fromEntries(
  NOTICING_TIMING_FIELDS.map(({ field }) => [field, 0]),
) as NoticingTiming;

export type NoticingTimingStorage = PersistedStorage<NoticingTiming>;

/** The refusal sentence for a value the store does not accept, or null when it accepts it. */
export function noticingTimingRefusal(field: NoticingTimingField, value: unknown): string | null {
  const range = NOTICING_TIMING_FIELDS.find((entry) => entry.field === field)!;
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

/** The five effective times in ms; 0 in an override keeps its default. */
export function noticingTiming(overrides: Partial<NoticingTiming>): NoticingTiming {
  const effective = { ...NOTICING_TIMING_DEFAULTS };
  for (const { field } of NOTICING_TIMING_FIELDS) {
    const value = overrides[field];
    if (value !== undefined && value > 0) effective[field] = value;
  }
  return effective;
}

export function createNoticingTimingSettings(opts?: { storage?: NoticingTimingStorage }) {
  return createOverrideRecordSettings<NoticingTiming>({
    storage: opts?.storage,
    empty: EMPTY,
    accept: (field, value) =>
      noticingTimingRefusal(field, value) === null ? (value as number) : undefined,
  });
}

export type NoticingTimingSettingsStore = ReturnType<typeof createNoticingTimingSettings>;

/** localStorage adapter for the device-wide noticing timing settings. */
export function localStorageNoticingTimingStorage(
  key = "yui.noticing-timing",
): NoticingTimingStorage {
  return localStorageStore<NoticingTiming>(key);
}
