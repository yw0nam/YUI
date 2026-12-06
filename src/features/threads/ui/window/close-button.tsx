/** The Threads window's × button, shared by the window head and the render-failure head. */

import { CROSS_SVG } from "../../../../ui/glyph/glyph-markup";
import { t } from "../../../../ui/i18n";

export interface CloseButtonProps {
  onClose(): void;
}

export function CloseButton({ onClose }: CloseButtonProps) {
  return (
    <button
      type="button"
      className="yui-threads__close"
      aria-label={t("threads.close")}
      onClick={onClose}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant glyph shared with other surfaces
      dangerouslySetInnerHTML={{ __html: CROSS_SVG }}
    />
  );
}
