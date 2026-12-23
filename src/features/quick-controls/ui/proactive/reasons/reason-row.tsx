/** One reason: the cue row's line with her mark, and the editor while it is open. */

import { clsx } from "clsx";
import { useRef } from "react";
import type {
  SpeakingReason,
  SpeakingReasonPatch,
  SpeakingReasonsSettingsStore,
} from "../../../../../settings/noticing/speaking-reasons-settings";
import { t } from "../../../../../ui/i18n";
import { CueLine } from "../cue-list/cue-row";
import { ReasonEditor } from "./reason-editor";
import { untilDay } from "./until-day";
import "../cue-list/cue-list.css";
import "./reasons-section.css";

const isComplete = (r: Pick<SpeakingReason, "label" | "applies">): boolean =>
  r.label.trim() !== "" && r.applies.trim() !== "";

/** Her mark on a reason she wrote or changed, with its end. */
function AgentMark({ reason: { until, once } }: { reason: SpeakingReason }) {
  const end = [
    until && t("speaking_reasons.until", { day: untilDay(until, Date.now()) }),
    once && t("speaking_reasons.once"),
  ].filter((part) => part);
  return (
    <span className="yui-reason__mark">
      <b>{t("speaking_reasons.by_agent")}</b>
      {end.map((part) => `, ${part}`)}
    </span>
  );
}

interface ReasonRowProps {
  reason: SpeakingReason;
  open: boolean;
  /** Added since the page opened: it turns on by itself once it is filled in. */
  fresh: boolean;
  store: Pick<SpeakingReasonsSettingsStore, "updateReason">;
  onToggle(): void;
  onRemove(): void;
}

export function ReasonRow({ reason, open, fresh, store, onToggle, onRemove }: ReasonRowProps) {
  const name = reason.label.trim() || t("speaking_reasons.new");
  const lean =
    reason.readiness === "normal" ? "" : `, ${t(`speaking_reasons.readiness_${reason.readiness}`)}`;
  // An edit that empties an on reason turns it back on when complete; a switch-off stays off.
  const resume = useRef(false);
  const switchedOff = useRef(false);

  function edit(patch: SpeakingReasonPatch): void {
    const was = isComplete(reason);
    const is = isComplete({ ...reason, ...patch });
    let enabled: boolean;
    if (!is) {
      if (reason.enabled) resume.current = true;
      enabled = false;
    } else if (was) {
      enabled = reason.enabled;
    } else {
      enabled = !switchedOff.current && (fresh || resume.current);
      resume.current = false;
    }
    store.updateReason(reason.id, { ...patch, enabled });
  }

  function setEnabled(enabled: boolean): void {
    switchedOff.current = !enabled;
    resume.current = false;
    store.updateReason(reason.id, { enabled });
  }

  return (
    <div
      className={clsx(
        "yui-cue yui-reason",
        !reason.enabled && "yui-cue--off",
        open && "yui-cue--expanded",
      )}
    >
      <CueLine
        name={name}
        preview={
          open || !reason.applies ? null : (
            <span className="yui-cue__ctx-preview" aria-hidden="true">
              <b>
                {t(`speaking_reasons.timing_${reason.timing}`)}
                {lean}
              </b>
              {" · "}
              {reason.applies}
            </span>
          )
        }
        mark={reason.by === "agent" ? <AgentMark reason={reason} /> : null}
        expanded={open}
        onToggle={onToggle}
        enabled={reason.enabled}
        switchLabel={name}
        switchDisabled={!isComplete(reason)}
        onEnabledChange={setEnabled}
        deleteLabel={t("speaking_reasons.delete_aria", { name })}
        deleteQuestion={t("speaking_reasons.delete_question")}
        onDelete={onRemove}
      />
      {open ? <ReasonEditor reason={reason} fresh={fresh} onEdit={edit} /> : null}
    </div>
  );
}
