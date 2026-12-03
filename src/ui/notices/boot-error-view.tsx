/** The boot-failure card as drawn: its title, dismiss button, guidance and detail. */

import { t } from "../i18n";
import { CROSS_SVG } from "../quick-controls/constants";
import type { BootErrorContent } from "./boot-error";

interface BootErrorViewProps {
  content: BootErrorContent;
  onDismiss: () => void;
}

export function BootErrorView({ content, onDismiss }: BootErrorViewProps) {
  return (
    <>
      <strong className="yui-boot-error__title">{content.title}</strong>
      <button
        type="button"
        className="yui-boot-error__dismiss"
        aria-label={t("boot.error_dismiss")}
        onClick={onDismiss}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant glyph shared with other surfaces
        dangerouslySetInnerHTML={{ __html: CROSS_SVG }}
      />
      <p className="yui-boot-error__guidance">{content.guidance}</p>
      <p className="yui-boot-error__detail">{content.detail}</p>
    </>
  );
}
