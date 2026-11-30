/** Signal chip groups — the rows the signal chips make: one per urgent source, then one batched row. */

import type { SignalChipItem } from "./signal-chips-model";

const BATCHED = "batched";

export interface ChipGroup {
  /** `urgent:<source>`, or `batched`. */
  key: string;
  /** Newest first. */
  items: SignalChipItem[];
}

/**
 * Groups `items` (newest first). Urgent groups keep their place in `previous`, the keys the last call
 * returned; a new one goes after them in the order its first chip arrived. The batched group comes last.
 */
export function groupChips(items: SignalChipItem[], previous: string[]): ChipGroup[] {
  const byKey = new Map<string, SignalChipItem[]>();
  for (const item of items.toReversed()) {
    const key = item.delivery === "urgent" ? `urgent:${item.group.envelope.source}` : BATCHED;
    byKey.set(key, [item, ...(byKey.get(key) ?? [])]);
  }
  const keys = [...previous, ...byKey.keys()].filter(
    (key, at, all) => key !== BATCHED && byKey.has(key) && all.indexOf(key) === at,
  );
  if (byKey.has(BATCHED)) keys.push(BATCHED);
  return keys.map((key) => ({ key, items: byKey.get(key)! }));
}
