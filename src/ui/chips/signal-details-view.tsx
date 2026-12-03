/** The signal details sheet as drawn: one signal group's source line, kind, label, time, and its raw items. */

import { Fragment } from "react";
import { getLocale, t } from "../i18n";
import { CROSS_SVG } from "../quick-controls/constants";
import { renderSourceLine } from "../signals/source-line";
import { usePrepended } from "../use-prepended/use-prepended";
import type { SignalChipItem } from "./signal-chips-model";

export interface SignalDetailsProps {
  item: SignalChipItem;
  onClose(): void;
  onDismiss(): void;
}

export function SignalDetails({ item, onClose, onDismiss }: SignalDetailsProps) {
  const { envelope, items } = item.group;
  const text = envelope.label ?? envelope.event_type;
  const { host } = usePrepended<HTMLDivElement>(
    () => renderSourceLine({ delivery: item.delivery, source: envelope.source, text }),
    [item.delivery, envelope.source, text, getLocale()],
  );
  const rows: [string, string][] = [["sigchip.kind", envelope.event_type]];
  if (envelope.label) rows.push(["sigchip.label", envelope.label]);
  rows.push([
    "sigchip.received",
    new Date(item.received_at).toLocaleTimeString(getLocale(), {
      hour: "2-digit",
      minute: "2-digit",
    }),
  ]);
  return (
    <div className="yui-sigdetails" role="dialog" aria-label={t("sigchip.details_aria")}>
      <div className="yui-sigdetails__head" ref={host}>
        <button
          type="button"
          className="yui-sigdetails__close"
          aria-label={t("sigchip.close")}
          onClick={onClose}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant glyph shared with other surfaces
          dangerouslySetInnerHTML={{ __html: CROSS_SVG }}
        />
      </div>
      <dl className="yui-sigdetails__rows">
        {rows.map(([key, value]) => (
          <Fragment key={key}>
            <dt>{t(key)}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
      <pre className="yui-sigdetails__items">{JSON.stringify(items, null, 1)}</pre>
      <button type="button" className="yui-sigdetails__dismiss" onClick={onDismiss}>
        {t("sigchip.dismiss")}
      </button>
    </div>
  );
}
