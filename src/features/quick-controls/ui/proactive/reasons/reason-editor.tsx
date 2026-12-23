/** An open reason's fields, saved as the user types, then its timing, its lean and, on her own, its end. */

import { useEffect, useLayoutEffect, useRef } from "react";
import {
  MAX_REASON_LABEL,
  MAX_REASON_TEXT,
  type SpeakingReadiness,
  type SpeakingReason,
  type SpeakingReasonPatch,
  type SpeakingTiming,
} from "../../../../../settings/noticing/speaking-reasons-settings";
import { Button } from "../../../../../ui/controls/button/button";
import { Segment } from "../../../../../ui/controls/segment/segment";
import { t } from "../../../../../ui/i18n";
import { untilDay } from "./until-day";

const TIMINGS: readonly SpeakingTiming[] = ["now", "break"];
const READINESSES: readonly SpeakingReadiness[] = ["low", "normal", "high"];

/** A one-line box that grows with its text. */
function TextRow({
  id,
  field,
  value,
  onChange,
}: {
  id: string;
  field: "applies" | "skips";
  value: string;
  onChange(value: string): void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the box is measured again for each text.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <div className="yui-reason__field">
      <label htmlFor={id}>{t(`speaking_reasons.${field}`)}</label>
      <textarea
        ref={box}
        id={id}
        className="yui-textarea yui-reason__text"
        rows={1}
        maxLength={MAX_REASON_TEXT}
        placeholder={t(`speaking_reasons.${field}_placeholder`)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <Limit length={value.length} max={MAX_REASON_TEXT} />
    </div>
  );
}

function Limit({ length, max }: { length: number; max: number }) {
  return length >= max ? (
    <p className="yui-reason__line" role="status">
      {t("speaking_reasons.limit_text", { n: max })}
    </p>
  ) : null;
}

/** When her reason ends and the way to keep it; a kept one stays until it is deleted. */
function End({ reason, onKeep }: { reason: SpeakingReason; onKeep(): void }) {
  const { until, once } = reason;
  if (!until && !once) return <p className="yui-reason__line">{t("speaking_reasons.kept")}</p>;
  return (
    <p className="yui-reason__line">
      {until
        ? t("speaking_reasons.until_foot", { day: untilDay(until, Date.now()) })
        : t("speaking_reasons.once_foot")}{" "}
      <Button variant="link" onClick={onKeep}>
        {t("speaking_reasons.keep")}
      </Button>
    </p>
  );
}

interface ReasonEditorProps {
  reason: SpeakingReason;
  /** Added just now: the name takes the focus, and the hint says how it turns on. */
  fresh: boolean;
  onEdit(patch: SpeakingReasonPatch): void;
}

export function ReasonEditor({ reason, fresh, onEdit }: ReasonEditorProps) {
  const name = useRef<HTMLInputElement>(null);
  const id = `yui-reason-${reason.id}`;
  const complete = reason.label.trim() !== "" && reason.applies.trim() !== "";

  // biome-ignore lint/correctness/useExhaustiveDependencies: the focus lands once, on a row that was just added.
  useEffect(() => {
    if (fresh) name.current?.focus();
  }, []);

  return (
    <div className="yui-reason__editor">
      <div className="yui-reason__field">
        <label htmlFor={`${id}-name`}>{t("speaking_reasons.name")}</label>
        <div className="yui-input-wrap">
          <input
            ref={name}
            id={`${id}-name`}
            type="text"
            className="yui-ep-input"
            maxLength={MAX_REASON_LABEL}
            placeholder={t("speaking_reasons.name_placeholder")}
            value={reason.label}
            onChange={(event) => onEdit({ label: event.target.value })}
          />
        </div>
        <Limit length={reason.label.length} max={MAX_REASON_LABEL} />
      </div>
      <TextRow
        id={`${id}-applies`}
        field="applies"
        value={reason.applies}
        onChange={(applies) => onEdit({ applies })}
      />
      {complete ? null : (
        <p className="yui-reason__line" role="status">
          {t(fresh ? "speaking_reasons.new_hint" : "speaking_reasons.incomplete")}
        </p>
      )}
      <TextRow
        id={`${id}-skips`}
        field="skips"
        value={reason.skips}
        onChange={(skips) => onEdit({ skips })}
      />
      <div className="yui-reason__choices">
        <div className="yui-reason__field">
          <span aria-hidden="true">{t("speaking_reasons.timing")}</span>
          <Segment
            options={TIMINGS.map((value) => ({
              value,
              label: t(`speaking_reasons.timing_${value}`),
            }))}
            value={reason.timing}
            label={t("speaking_reasons.timing")}
            onValueChange={(timing) => onEdit({ timing })}
          />
        </div>
        <div className="yui-reason__field">
          <span aria-hidden="true">{t("speaking_reasons.readiness")}</span>
          <Segment
            options={READINESSES.map((value) => ({
              value,
              label: t(`speaking_reasons.readiness_${value}`),
            }))}
            value={reason.readiness}
            label={t("speaking_reasons.readiness")}
            onValueChange={(readiness) => onEdit({ readiness })}
          />
        </div>
      </div>
      {reason.by === "agent" ? (
        <End reason={reason} onKeep={() => onEdit({ until: null, once: null })} />
      ) : null}
    </div>
  );
}
