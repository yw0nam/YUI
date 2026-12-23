/** A quiet toggle over a part of the Plugin request card that stays closed until asked for. */

import { Button } from "../../../../ui/controls/button/button";
import { Glyph } from "../../../../ui/glyph/glyph";
import { BOLD_ICON_ATTRS, CHEVRON_PATHS } from "../../../../ui/glyph/glyph-markup";

interface FoldToggleProps {
  label: string;
  open: boolean;
  onToggle(): void;
}

export function FoldToggle({ label, open, onToggle }: FoldToggleProps) {
  return (
    <Button
      variant="quiet"
      size="sm"
      className="yui-plugin-card__toggle"
      aria-expanded={open}
      onClick={onToggle}
    >
      <Glyph attrs={BOLD_ICON_ATTRS} paths={CHEVRON_PATHS} />
      {label}
    </Button>
  );
}
