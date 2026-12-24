/** One row and one matter are asked and fired once a local day; kept in memory only. */

import type { SpeakingReason } from "../../../settings/noticing/speaking-reasons-settings";
import { localDay } from "./decision-state";
import type { WindowNow } from "./moments";

/** The record's title normaliser: leading "(n) " off, trimmed and lower case; other digits stay. */
export function normalizedTitle(title: string): string {
  const trimmed = title.trim();
  const match = /^\(([0-9]+)\) /.exec(trimmed);
  const rest = match !== null ? trimmed.slice(match[0].length) : trimmed;
  return rest.trim().toLowerCase();
}

export interface RepeatGuard {
  /** Whether this row and matter were already noted today. */
  seen(row: SpeakingReason, window: WindowNow, now: number): boolean;
  /** Notes the pair for the local day of `now`. */
  note(row: SpeakingReason, window: WindowNow, now: number): void;
  clear(): void;
}

export function createRepeatGuard(): RepeatGuard {
  const seen = new Set<string>();
  const keyOf = (row: SpeakingReason, window: WindowNow, now: number): string => {
    const day = localDay(now);
    const matter = row.timing === "break" ? "" : `${window.app}\n${normalizedTitle(window.title)}`;
    return `${day}\n${row.id}\n${matter}`;
  };
  return {
    seen: (row, window, now) => seen.has(keyOf(row, window, now)),
    note: (row, window, now) => {
      seen.add(keyOf(row, window, now));
    },
    clear: () => seen.clear(),
  };
}
