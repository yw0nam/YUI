/** A reason's last day in the words of the page: today, a weekday within the week, else its date. */

import { getLocale, t } from "./i18n";

const DAY_MS = 86_400_000;

// Noon keeps the day the same on both sides of a clock change.
const noonOf = (date: string): Date => new Date(`${date}T12:00:00`);

const daysAhead = (date: string, now: number): number =>
  Math.round((noonOf(date).getTime() - new Date(now).setHours(12, 0, 0, 0)) / DAY_MS);

export const isTomorrow = (date: string, now: number): boolean => daysAhead(date, now) === 1;

export function untilDay(until: string, now: number): string {
  const ahead = daysAhead(until, now);
  if (ahead <= 0) return t("speaking_reasons.today");
  return noonOf(until).toLocaleDateString(
    getLocale(),
    ahead < 7 ? { weekday: "long" } : { month: "long", day: "numeric" },
  );
}
