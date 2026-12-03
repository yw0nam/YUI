/** The chip column's "+N" button as drawn: the urgent dot and the label. */

import { useSyncExternalStore } from "react";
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
    <>
      <span className="yui-sigchip__dot" aria-hidden="true" hidden={!dot} />
      {label}
    </>
  );
}
