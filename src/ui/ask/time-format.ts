/** A duration in whole seconds as m:ss, the Ask window's time form. */
export function formatMmss(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
