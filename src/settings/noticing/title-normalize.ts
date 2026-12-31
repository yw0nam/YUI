/** The record's title normaliser: leading "(n) " off, trimmed and lower case; other digits stay. */

export function normalizeTitle(title: string): string {
  const trimmed = title.trim();
  const match = /^\(([0-9]+)\) /.exec(trimmed);
  const rest = match !== null ? trimmed.slice(match[0].length) : trimmed;
  return rest.trim().toLowerCase();
}
