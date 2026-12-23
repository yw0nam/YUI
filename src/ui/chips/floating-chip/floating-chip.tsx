/** The pill that floats over the desktop: an optional icon, a label and an optional count on the Plate. */

import { clsx } from "clsx";
import type { ComponentProps } from "react";
import { FloatingChipContent, type FloatingChipContentProps } from "./floating-chip-content";

type FloatingChipProps = Omit<ComponentProps<"button">, "children"> & FloatingChipContentProps;

export function FloatingChip({ icon, label, count, className, ...rest }: FloatingChipProps) {
  return (
    <button {...rest} type="button" className={clsx("yui-floating-chip", className)}>
      <FloatingChipContent icon={icon} label={label} count={count} />
    </button>
  );
}
