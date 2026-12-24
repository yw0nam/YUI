/** A reason's fields, saved as the user types, then its timing and its lean. */

import { useLayoutEffect, useRef } from "react";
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

const TIMINGS: readonly SpeakingTiming[] = ["urgent", "now", "break"];
const READINESSES: readonly SpeakingReadiness[] = ["low", "normal", "high"];

/** A one-line box that grows with its text. */
function TextRow({
  id,
  field,
  value,
  onChange,
}: {
  id: string;
  field: "applies" | "skips" | "does";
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

interface ReasonEditorProps {
  reason: SpeakingReason;
  onEdit(patch: SpeakingReasonPatch): void;
  onDone(): void;
}

export function ReasonEditor({ reason, onEdit, onDone }: ReasonEditorProps) {
  const name = useRef<HTMLInputElement>(null);
  const id = `yui-reason-${reason.id}`;
  const complete = reason.label.trim() !== "" && reason.applies.trim() !== "";

  useLayoutEffect(() => name.current?.focus(), []);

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
          {t("speaking_reasons.new_hint")}
        </p>
      )}
      <TextRow
        id={`${id}-skips`}
        field="skips"
        value={reason.skips}
        onChange={(skips) => onEdit({ skips })}
      />
      <TextRow
        id={`${id}-does`}
        field="does"
        value={reason.does}
        onChange={(does) => onEdit({ does })}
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
          {reason.timing === "urgent" ? (
            <p className="yui-reason__line" role="status">
              {t("speaking_reasons.urgent_hint")}
            </p>
          ) : null}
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
      <div>
        <Button size="sm" onClick={onDone}>
          {t("speaking_reasons.done")}
        </Button>
      </div>
    </div>
  );
}
