/** Wires the pet window's chip column: its attachment to the surfaces and its left-hand side. */

import { listenCurrentWindowBlur } from "../../io/window/current-window";
import type { DominantHandSettingsStore } from "../../settings/avatar/dominant-hand-settings";
import { attachChipColumn } from "../../ui/surfaces/chip-column";
import { wireChipColumnSide } from "../../ui/surfaces/chip-column-side";

export function wireChipColumn(deps: {
  root: HTMLElement;
  column: HTMLElement;
  statusLabelEl: HTMLElement;
  dominantHand: Pick<DominantHandSettingsStore, "get" | "subscribe">;
  register: (dispose: () => void) => void;
}): void {
  const { register } = deps;
  register(
    attachChipColumn(deps.root, {
      statusLabel: deps.statusLabelEl,
      onWindowBlur: listenCurrentWindowBlur,
    }),
  );
  register(
    wireChipColumnSide({
      column: deps.column,
      hand: deps.dominantHand,
    }),
  );
}
