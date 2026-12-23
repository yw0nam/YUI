/** One active-hours span row: start – end (next day) · pace · remove. */

import "../../../../../ui/controls/number-field/number-field.css";
import { useLayoutEffect, useRef } from "react";
import {
  PACES,
  type Pace,
  type Span,
  wrapsMidnight,
} from "../../../../../settings/active-hours/spans";
import { Button } from "../../../../../ui/controls/button/button";
import { Select } from "../../../../../ui/controls/select";
import { Glyph } from "../../../../../ui/glyph/glyph";
import { BOLD_ICON_ATTRS, CROSS_PATHS } from "../../../../../ui/glyph/glyph-markup";
import { t } from "../../../../../ui/i18n";
import { setValue } from "../../sections/set-value/set-value";

export function SpanRow({
  span,
  onPace,
  onRemove,
}: {
  span: Span;
  onPace(pace: Pace): void;
  onRemove(row: HTMLElement): void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const start = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    setValue(start.current, span.start);
    setValue(end.current, span.end);
  });

  return (
    <div className="yui-row yui-cue yui-hours__span" ref={row}>
      <div className="yui-hours__range">
        <input
          ref={start}
          type="time"
          className="yui-time-input"
          aria-label={t("active_hours.start_aria")}
        />
        <span className="yui-hours__dash" aria-hidden="true">
          –
        </span>
        <input
          ref={end}
          type="time"
          className="yui-time-input"
          aria-label={t("active_hours.end_aria")}
        />
        {wrapsMidnight(span) && <span className="yui-num__unit">{t("active_hours.next_day")}</span>}
      </div>
      <div className="yui-hours__end">
        <Select<Pace>
          className="yui-hours__pace"
          aria-label={t("active_hours.pace_aria")}
          value={span.pace}
          items={PACES.map((p) => ({ value: p, label: t(`active_hours.pace_${p}`) }))}
          onValueChange={onPace}
        />
        <Button
          variant="quiet"
          size="sm"
          iconOnly
          className="yui-cue__delete"
          aria-label={t("active_hours.remove_aria")}
          onClick={() => row.current && onRemove(row.current)}
        >
          <Glyph attrs={BOLD_ICON_ATTRS} paths={CROSS_PATHS} />
        </Button>
      </div>
    </div>
  );
}
