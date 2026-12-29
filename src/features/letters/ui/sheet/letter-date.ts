/** Calendar-day relative dates for the letter sheet head and past list ("Today", "3 days ago", "Last week"). */

import { getLocale } from "../../../../ui/i18n";

const DAY_MS = 86_400_000;

function localDayStartUtc(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Whole local calendar days between `at` and `now`, formatted via RelativeTimeFormat with uppercase initial. */
export function letterDate(at: number, now: number): string {
  const days = Math.max(0, Math.round((localDayStartUtc(now) - localDayStartUtc(at)) / DAY_MS));
  const locale = getLocale();
  const fmt = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

  let raw: string;
  if (days < 7) raw = fmt.format(-days, "day");
  else if (days < 30) raw = fmt.format(-Math.floor(days / 7), "week");
  else if (days < 365) raw = fmt.format(-Math.floor(days / 30), "month");
  else raw = fmt.format(-Math.floor(days / 365), "year");

  return raw ? raw[0]!.toLocaleUpperCase(locale) + raw.slice(1) : raw;
}
