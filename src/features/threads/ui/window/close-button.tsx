/** The Threads window's × button, shared by the window head and the render-failure head. */

import { Button } from "../../../../ui/controls/button/button";
import { Glyph } from "../../../../ui/glyph/glyph";
import { CROSS_PATHS, ICON_ATTRS } from "../../../../ui/glyph/glyph-markup";
import { t } from "../../../../ui/i18n";

export interface CloseButtonProps {
  onClose(): void;
}

export function CloseButton({ onClose }: CloseButtonProps) {
  return (
    <Button
      className="yui-threads__close"
      variant="quiet"
      iconOnly
      aria-label={t("threads.close")}
      onClick={onClose}
    >
      <Glyph attrs={ICON_ATTRS} paths={CROSS_PATHS} />
    </Button>
  );
}
