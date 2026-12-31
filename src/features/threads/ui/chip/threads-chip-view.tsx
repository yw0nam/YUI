/** The Threads chip as drawn: its icon, its label and the count of what waits. */

import { useSyncExternalStore } from "react";
import { FloatingChipContent } from "../../../../ui/chips/floating-chip/floating-chip-content";
import { Icon } from "../../../../ui/glyph/icon/icon";
import type { DrawStore } from "../../../../ui/react-root/draw-store";

export interface ThreadsChipDraw {
  label: string;
  count: string;
}

interface ThreadsChipViewProps {
  store: DrawStore<ThreadsChipDraw>;
}

export function ThreadsChipView({ store }: ThreadsChipViewProps) {
  const { label, count } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <FloatingChipContent icon={<Icon name="threads" size={18} />} label={label} count={count} />
  );
}
