/** The boot-failure card as drawn: its title, dismiss button, guidance and detail. */

import { Glyph } from "../glyph/glyph";
import { t } from "../i18n";
import type { BootErrorContent } from "./boot-error";

const DISMISS_PATHS =
  '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';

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
      >
        <Glyph
          attrs={{ viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true" }}
          paths={DISMISS_PATHS}
        />
      </button>
      <p className="yui-boot-error__guidance">{content.guidance}</p>
      <p className="yui-boot-error__detail">{content.detail}</p>
    </>
  );
}
