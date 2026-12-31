/** The chip column's "+N" button as drawn: the urgent dot and the label. */

import { useSyncExternalStore } from "react";
import { FloatingChipContent } from "../chips/floating-chip/floating-chip-content";
import type { DrawStore } from "../react-root/draw-store";

export interface ChipFoldDraw {
  /** Whether the urgent dot leads the label. */
  dot: boolean;
  label: string;
}

interface ChipFoldViewProps {
  store: DrawStore<ChipFoldDraw>;
}

export function ChipFoldView({ store }: ChipFoldViewProps) {
  const { dot, label } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <FloatingChipContent
      icon={<span className="yui-sigchip__dot" aria-hidden="true" hidden={!dot} />}
      label={label}
    />
  );
}
