/** The Threads chip as drawn: one mark per waiting source, its label and its count. */

import { useSyncExternalStore } from "react";
import type { DrawStore } from "../../../../ui/react-root/draw-store";

export interface ThreadsChipMark {
  /** The Thread source, which keeps the mark's place across snapshots. */
  source: string;
  glyph: string;
  name: string;
}

export interface ThreadsChipDraw {
  marks: ThreadsChipMark[];
  label: string;
  count: string;
}

interface ThreadsChipViewProps {
  store: DrawStore<ThreadsChipDraw>;
}

export function ThreadsChipView({ store }: ThreadsChipViewProps) {
  const { marks, label, count } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <>
      <span className="yui-threadchip__marks" aria-hidden="true">
        {marks.map((mark) => (
          <span key={mark.source} className="yui-threadchip__mark" title={mark.name}>
            {mark.glyph}
          </span>
        ))}
      </span>
      <span className="yui-threadchip__label">{label}</span>
      <span className="yui-threadchip__count" aria-hidden="true">
        {count}
      </span>
    </>
  );
}
