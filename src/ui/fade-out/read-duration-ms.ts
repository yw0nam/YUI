/** Reads a CSS duration token in ms; null where it is absent. A release build's minifier rewrites 200ms as .2s. */
export function readDurationMs(el: Element, token: string): number | null {
  const raw = getComputedStyle(el).getPropertyValue(token).trim();
  if (raw === "") return null;
  const value = Number.parseFloat(raw);
  const ms = raw.endsWith("s") && !raw.endsWith("ms") ? value * 1000 : value;
  return Number.isFinite(ms) ? ms : null;
}
