/** A reason's last day in the words of the page: today, a weekday within the week, else its date. */

import { getLocale, t } from "../../../../../ui/i18n";

const DAY_MS = 86_400_000;

export function untilDay(until: string, now: number): string {
  // Noon keeps the day the same on both sides of a clock change.
  const day = new Date(`${until}T12:00:00`);
  const today = new Date(now).setHours(12, 0, 0, 0);
  const ahead = Math.round((day.getTime() - today) / DAY_MS);
  if (ahead <= 0) return t("speaking_reasons.today");
  return day.toLocaleDateString(
    getLocale(),
    ahead < 7 ? { weekday: "long" } : { month: "long", day: "numeric" },
  );
}
