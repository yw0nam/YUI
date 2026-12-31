/** Boot-failure card view: title, dismiss button, guidance, optional Try again button, and folded raw detail. */

import "../controls/controls.css";
import { Button } from "../controls/button/button";
import { Disclosure } from "../controls/disclosure";
import { Glyph } from "../glyph/glyph";
import { BOLD_ICON_ATTRS, CROSS_PATHS } from "../glyph/glyph-markup";
import { t } from "../i18n";
import type { BootErrorContent } from "./boot-error";

interface BootErrorViewProps {
  content: BootErrorContent;
  onDismiss: () => void;
}

export function BootErrorView({ content, onDismiss }: BootErrorViewProps) {
  return (
    <>
      <strong className="yui-boot-error__title">{content.title}</strong>
      <Button
        className="yui-boot-error__dismiss"
        variant="quiet"
        size="sm"
        iconOnly
        aria-label={t("boot.error_dismiss")}
        onClick={onDismiss}
      >
        <Glyph attrs={BOLD_ICON_ATTRS} paths={CROSS_PATHS} />
      </Button>
      <p className="yui-boot-error__guidance">{content.guidance}</p>
      {content.retry && (
        <Button className="yui-boot-error__retry" variant="soft" onClick={() => location.reload()}>
          {t("boot.retry")}
        </Button>
      )}
      <Disclosure label={t("boot.error_detail")}>
        <p className="yui-boot-error__detail">{content.detail}</p>
      </Disclosure>
    </>
  );
}
