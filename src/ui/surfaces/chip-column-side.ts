/** Chip column side — the column stands on screen left for a left-handed character, whose tool panel comes up on screen right. */

import type { DominantHandSettingsStore } from "../../settings/avatar/dominant-hand-settings";

export function wireChipColumnSide(deps: {
  column: HTMLElement;
  hand: Pick<DominantHandSettingsStore, "get" | "subscribe">;
}): () => void {
  const { column, hand } = deps;
  const sync = (): void => {
    if (hand.get().hand === "left") column.dataset.side = "left";
    else delete column.dataset.side;
  };
  sync();
  return hand.subscribe(sync);
}
