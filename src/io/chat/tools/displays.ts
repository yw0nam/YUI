/** The displays a tool call can name, by index or a part of the name. */

export interface NamedDisplay {
  index: number;
  name?: string;
}

/** The one display `value` names, or null when none or several match. Digits alone are an index. */
export function findDisplay(value: unknown, displays: readonly NamedDisplay[]): number | null {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  const index = /^\d+$/.test(text) ? Number(text) : value;
  if (typeof index === "number") return displays.some((d) => d.index === index) ? index : null;
  if (text === "") return null;
  const whole = displays.filter((d) => d.name?.toLowerCase() === text);
  const named =
    whole.length > 0 ? whole : displays.filter((d) => d.name?.toLowerCase().includes(text));
  return named.length === 1 ? named[0]!.index : null;
}

/** `displays: 0 "Built-in Retina Display", 1 "LG ULTRAFINE"`, for an answer to a call that named none. */
export function listDisplays(displays: readonly NamedDisplay[]): string {
  const rows = displays.map((d) => (d.name ? `${d.index} "${d.name}"` : d.index));
  return `displays: ${rows.join(", ") || "none"}`;
}
