/** The span editor of the day row: the span rows, Add time span and Reset to default; any edit writes the whole list. */

import { useEffect, useRef } from "react";
import type { Logger } from "../../../../../logger";
import type { ActiveHoursSettingsStore } from "../../../../../settings/active-hours/active-hours-settings";
import { type Pace, type Span, TIME_RE } from "../../../../../settings/active-hours/spans";
import { Button } from "../../../../../ui/controls/button/button";
import { t } from "../../../../../ui/i18n";
import { PLUS_GLYPH } from "../../glyphs";
import { SpanRow } from "./span-row";
import "./active-hours-editor.css";

type Edit = { skip: HTMLElement } | { index: number; pace: Pace };

export interface ActiveHoursEditorProps {
  store: Pick<ActiveHoursSettingsStore, "setSpans" | "reset">;
  spans: readonly Span[];
  /** True when the store holds edited spans, so Reset to default shows. */
  edited: boolean;
  log: Logger;
}

export function ActiveHoursEditor({ store, spans, edited, log }: ActiveHoursEditorProps) {
  const list = useRef<HTMLDivElement>(null);
  const spansRef = useRef(spans);
  spansRef.current = spans;

  // Time fields commit on their native change; the row list is read whole and written at once.
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const onChange = (event: Event): void => {
      if (!(event.target as HTMLElement).matches(".yui-time-input")) return;
      writeRows(el, spansRef.current, store);
    };
    el.addEventListener("change", onChange);
    return () => el.removeEventListener("change", onChange);
  }, [store]);

  return (
    <>
      <div className="yui-cue-list" ref={list}>
        {spans.map((span, i) => (
          <SpanRow
            // biome-ignore lint/suspicious/noArrayIndexKey: a row is its position in the list
            key={i}
            span={span}
            onPace={(pace) => writeRows(list.current, spans, store, { index: i, pace })}
            onRemove={(row) => writeRows(list.current, spans, store, { skip: row })}
          />
        ))}
      </div>
      <div className="yui-row yui-row--action yui-hours__actions">
        <Button
          size="sm"
          onClick={() =>
            store.setSpans([...spans, { start: "09:00", end: "10:00", pace: "normal" }])
          }
        >
          {PLUS_GLYPH}
          {t("active_hours.add")}
        </Button>
        <Button
          variant="link"
          hidden={!edited}
          onClick={() => {
            store.reset();
            log.info("active_hours_reset");
          }}
        >
          {t("active_hours.reset")}
        </Button>
      </div>
    </>
  );
}

/** Writes the rows the user has edited, keeping every unsaved line's time. */
function writeRows(
  list: HTMLElement | null,
  spans: readonly Span[],
  store: Pick<ActiveHoursSettingsStore, "setSpans">,
  edit?: Edit,
): void {
  if (!list) return;
  const rows = [...list.querySelectorAll<HTMLElement>(".yui-hours__span")];
  const next: Span[] = [];
  for (const [i, row] of rows.entries()) {
    if (edit && "skip" in edit && row === edit.skip) continue;
    const [start, end] = row.querySelectorAll<HTMLInputElement>(".yui-time-input");
    if (!TIME_RE.test(start.value) || !TIME_RE.test(end.value)) return;
    const pace = edit && "index" in edit && edit.index === i ? edit.pace : spans[i]!.pace;
    next.push({ start: start.value, end: end.value, pace });
  }
  store.setSpans(next);
}
