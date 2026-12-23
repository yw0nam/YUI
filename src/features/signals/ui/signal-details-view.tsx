/** The signal details sheet as drawn: one signal group's source line, what that line leaves out, its time, and its raw items folded. */

import "../../../ui/controls/controls.css";
import { Button } from "../../../ui/controls/button/button";
import { Disclosure } from "../../../ui/controls/disclosure";
import { Glyph } from "../../../ui/glyph/glyph";
import { BOLD_ICON_ATTRS, CROSS_PATHS } from "../../../ui/glyph/glyph-markup";
import { getLocale, t } from "../../../ui/i18n";
import { SourceLine } from "../../../ui/signals/source-line-view";
import type { SignalChipItem } from "./signal-chips-model";

interface SignalDetailsProps {
  item: SignalChipItem;
  onClose(): void;
  onDismiss(): void;
}

export function SignalDetails({ item, onClose, onDismiss }: SignalDetailsProps) {
  const { envelope, items } = item.group;
  return (
    <div className="yui-sigdetails" role="dialog" aria-label={t("sigchip.details_aria")}>
      <div className="yui-sigdetails__head">
        <SourceLine
          delivery={item.delivery}
          source={envelope.source}
          text={envelope.label ?? envelope.event_type}
        />
        <Button
          className="yui-sigdetails__close"
          variant="quiet"
          size="sm"
          iconOnly
          aria-label={t("sigchip.close")}
          onClick={onClose}
        >
          <Glyph attrs={BOLD_ICON_ATTRS} paths={CROSS_PATHS} />
        </Button>
      </div>
      <dl className="yui-sigdetails__rows">
        {envelope.label && (
          <>
            <dt>{t("sigchip.kind")}</dt>
            <dd>{envelope.event_type}</dd>
          </>
        )}
        <dt>{t("sigchip.received")}</dt>
        <dd>
          {new Date(item.received_at).toLocaleTimeString(getLocale(), {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </dd>
      </dl>
      <Disclosure label={t("sigchip.raw")}>
        <pre className="yui-sigdetails__items">{JSON.stringify(items, null, 1)}</pre>
      </Disclosure>
      <Button className="yui-sigdetails__dismiss" size="sm" onClick={onDismiss}>
        {t("sigchip.dismiss")}
      </Button>
    </div>
  );
}
