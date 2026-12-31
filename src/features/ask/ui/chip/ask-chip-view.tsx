/** The Ask chip's contents: its icon, arrow, label and countdown. */

import { useSyncExternalStore } from "react";
import { FloatingChipContent } from "../../../../ui/chips/floating-chip/floating-chip-content";
import { Icon } from "../../../../ui/glyph/icon/icon";
import type { DrawStore } from "../../../../ui/react-root/draw-store";

export interface AskChipDraw {
  /** The visible text, which is also the button's accessible name. */
  label: string;
  /** "" or the arrow toward the side the Ask window took. */
  arrow: "" | "←" | "→";
  /** "" or " · mm:ss" to the nearest deadline while the card is hidden. */
  time: string;
  /** The Ask window did not open. */
  failed: boolean;
}

interface AskChipViewProps {
  store: DrawStore<AskChipDraw>;
}

export function AskChipView({ store }: AskChipViewProps) {
  const { label, arrow, time, failed } = useSyncExternalStore(store.subscribe, store.get);
  const pointer = (
    <span className="yui-askchip__arrow" aria-hidden="true">
      {arrow}
    </span>
  );
  return (
    <FloatingChipContent
      icon={<Icon name={failed ? "warn" : "ask"} size={18} />}
      label={
        <>
          {arrow === "←" && pointer}
          <span className="yui-askchip__label">{label}</span>
          <span className="yui-askchip__time" aria-hidden="true">
            {time}
          </span>
          {arrow !== "←" && pointer}
        </>
      }
    />
  );
}
