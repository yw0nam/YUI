/** The last ten seconds before a page's deadline: its time left turns Danger and its pager arrow takes a dot. */

/** How many seconds before its deadline a page is low on time. */
export const LOW_TIME_S = 10;

export const LOW_TIME_MS = LOW_TIME_S * 1000;

/** Whether a deadline falls inside the last ten seconds at `now`. */
export function isLowTime(expiresAt: number, now: number): boolean {
  return expiresAt - now < LOW_TIME_MS;
}
