/** The local calendar day as `YYYY-MM-DD`, and its day number for counting days. */

const DAY_MS = 86_400_000;
const pad = (value: number): string => String(value).padStart(2, "0");

export function localDay(ts: number): string {
  const date = new Date(ts);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function localDayNumber(ts: number): number {
  const date = new Date(ts);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}
