/** When a used-up quota opens again, in the user's own time zone. */

import { getLocale, t } from "../../../../../ui/i18n";

/** The hour, with its minutes only when it is not a full one. */
export function clockTime(ms: number): string {
  const at = new Date(ms);
  return at.toLocaleTimeString(getLocale(), {
    hour: "numeric",
    ...(at.getMinutes() ? { minute: "2-digit" as const } : {}),
  });
}

/** The hour with its day: a daily quota opens again today or tomorrow. */
export function quotaTime(ms: number, now: number): string {
  const sameDay = new Date(ms).toDateString() === new Date(now).toDateString();
  return t(sameDay ? "noticing.time_today" : "noticing.time_tomorrow", { time: clockTime(ms) });
}
