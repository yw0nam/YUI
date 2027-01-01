/** Timing row inside Remembers what I'm doing: five NumberRows over NOTICING_TIMING_FIELDS and Reset to default. */

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { WindowPictureState } from "../../../../../settings/noticing/noticing-settings";
import {
  NOTICING_TIMING_FIELDS,
  type NoticingTiming,
  type NoticingTimingField,
  type NoticingTimingFieldSpec,
  type NoticingTimingSettingsStore,
  noticingTiming,
  noticingTimingRefusal,
} from "../../../../../settings/noticing/noticing-timing-settings";
import { Button } from "../../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { NumberRow } from "../../sections/number-row/number-row";

export interface TimingRowProps {
  store: NoticingTimingSettingsStore;
  overrides: Readonly<NoticingTiming>;
  /** Whether window pictures can be sent now, from windowPictureState. */
  picState: WindowPictureState;
  onChange(): void;
  onResetAnnounce(text: string): void;
}

const RESET_ALL = Object.fromEntries(
  NOTICING_TIMING_FIELDS.map(({ field }) => [field, 0]),
) as NoticingTiming;

function fieldSub(spec: NoticingTimingFieldSpec, picState: WindowPictureState): string | undefined {
  if (spec.field === "picture_interval_ms") {
    if (picState === "unsupported") return t("screenshot.window_using_unsupported");
    if (picState === "off" || picState === "setup") return t("noticing.timing_pic_off");
    return undefined;
  }
  if (spec.field === "break_wait_ms") return t("noticing.timing_break_wait_sub");
  if (spec.field === "response_timeout_ms") return t("noticing.timing_response_timeout_sub");
  return undefined;
}

export function TimingRow({
  store,
  overrides,
  picState,
  onChange,
  onResetAnnounce,
}: TimingRowProps) {
  const [refused, setRefused] = useState<Partial<Record<NoticingTimingField, number>>>({});
  const resetRef = useRef<HTMLDivElement>(null);

  const effective = noticingTiming(overrides);
  const changed = NOTICING_TIMING_FIELDS.filter(
    ({ field, defaultMs }) => effective[field] !== defaultMs,
  ).length;
  const pictureOff = picState === "off" || picState === "setup" || picState === "unsupported";

  const commitField = (spec: NoticingTimingFieldSpec, typed: number | null): void => {
    const ms = typed !== null && Number.isInteger(typed) && typed > 0 ? typed * spec.unitMs : -1;
    if (noticingTimingRefusal(spec.field, ms) !== null) {
      const kept = Math.round(effective[spec.field] / spec.unitMs);
      setRefused((prev) => ({ ...prev, [spec.field]: kept }));
      return;
    }
    setRefused((prev) => {
      if (prev[spec.field] === undefined) return prev;
      const next = { ...prev };
      delete next[spec.field];
      return next;
    });
    onChange();
    store.set({
      [spec.field]: ms === spec.defaultMs ? 0 : ms,
    } as Partial<NoticingTiming>);
  };

  const reset = (keyboard: boolean): void => {
    const body = resetRef.current?.closest(".yui-disclosure-row__body");
    setRefused({});
    flushSync(() => {
      store.set(RESET_ALL);
    });
    onResetAnnounce(t("noticing.timing_reset_announce"));
    if (keyboard) {
      body?.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus({ preventScroll: true });
    }
  };

  return (
    <DisclosureRow
      label={t("noticing.timing_title")}
      value={
        changed > 0 ? t("noticing.timing_changed", { n: changed }) : t("noticing.timing_default")
      }
    >
      {NOTICING_TIMING_FIELDS.map((spec) => {
        const disabled = spec.field === "picture_interval_ms" && pictureOff;
        const minutes = spec.unitMs === 60_000;
        const current = Math.round(effective[spec.field] / spec.unitMs);
        const hint =
          !disabled && refused[spec.field] === current
            ? t(minutes ? "noticing.timing_range_kept_min" : "noticing.timing_range_kept_sec", {
                min: spec.min,
                max: spec.max,
                kept: current,
              })
            : "";
        return (
          <NumberRow
            key={spec.field}
            id={`yui-noticing-timing-${spec.field}`}
            label={t(spec.labelKey)}
            sub={fieldSub(spec, picState)}
            hint={hint}
            min={spec.min}
            max={spec.max}
            disabled={disabled}
            unit={t(minutes ? "reactions.minutes_suffix" : "reactions.seconds_suffix")}
            value={current}
            commit={(typed) => commitField(spec, typed)}
          />
        );
      })}
      {changed > 0 ? (
        <div className="yui-noticing__timing-reset" ref={resetRef}>
          <Button variant="link" onClick={(e) => reset(e.detail === 0)}>
            {t("active_hours.reset")}
          </Button>
        </div>
      ) : null}
    </DisclosureRow>
  );
}
