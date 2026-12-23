/** The cross that dismisses a floating chip, inside the pill after the button that opens it. */

import { clsx } from "clsx";
import type { ComponentProps } from "react";
import { Button } from "../../controls/button/button";
import { Glyph } from "../../glyph/glyph";
import { BOLD_ICON_ATTRS, CROSS_PATHS } from "../../glyph/glyph-markup";
import "./floating-chip.css";

type FloatingChipCrossProps = Omit<ComponentProps<"button">, "children"> & { "aria-label": string };

export function FloatingChipCross({ className, ...rest }: FloatingChipCrossProps) {
  return (
    <Button
      {...rest}
      className={clsx("yui-floating-chip__cross", className)}
      variant="quiet"
      size="sm"
      iconOnly
    >
      <Glyph attrs={BOLD_ICON_ATTRS} paths={CROSS_PATHS} />
    </Button>
  );
}
