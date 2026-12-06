/** The Ask chip's contents: its dot, arrow, label and countdown. */

import { useSyncExternalStore } from "react";
import type { DrawStore } from "../../../../ui/react-root/draw-store";

export interface AskChipDraw {
  /** The visible text, which is also the button's accessible name. */
  label: string;
  /** "" or the arrow toward the side the Ask window took. */
  arrow: "" | "←" | "→";
  /** "" or " · mm:ss" to the nearest deadline while the card is hidden. */
  time: string;
}

interface AskChipViewProps {
  store: DrawStore<AskChipDraw>;
}

export function AskChipView({ store }: AskChipViewProps) {
  const { label, arrow, time } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <>
      <span className="yui-askchip__dot" aria-hidden="true" />
      <span className="yui-askchip__arrow" aria-hidden="true">
        {arrow}
      </span>
      <span className="yui-askchip__text">
        <span className="yui-askchip__label">{label}</span>
        <span className="yui-askchip__time" aria-hidden="true">
          {time}
        </span>
      </span>
    </>
  );
}
