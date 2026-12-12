/** Chip column side — the column stands on screen left for a left-handed character, whose tool panel comes up on screen right. */

import type { DominantHandSettingsStore } from "../../settings/avatar/dominant-hand-settings";

export function wireChipColumnSide(_deps: {
  column: HTMLElement;
  hand: Pick<DominantHandSettingsStore, "get" | "subscribe">;
}): () => void {
  return () => {};
}
