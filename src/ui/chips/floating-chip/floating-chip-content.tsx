/** What a floating chip draws inside its button, for a facade that owns the button element. */

import type { ReactNode } from "react";
import "./floating-chip.css";

export interface FloatingChipContentProps {
  /** A sticker icon, a face or a state dot. */
  icon?: ReactNode;
  label: ReactNode;
  /** Drawn as a badge and left out of the chip's name, so its `aria-label` says it. */
  count?: ReactNode;
}

export function FloatingChipContent({ icon, label, count }: FloatingChipContentProps) {
  return (
    <>
      {icon}
      <span className="yui-floating-chip__label">{label}</span>
      {count !== undefined && (
        <span className="yui-floating-chip__count" aria-hidden="true">
          {count}
        </span>
      )}
    </>
  );
}
