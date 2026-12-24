/** One reason: its name and its switch; the name opens what it says, and editing is one click further. */

import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type {
  SpeakingReason,
  SpeakingReasonPatch,
  SpeakingReasonsSettingsStore,
} from "../../../../../settings/noticing/speaking-reasons-settings";
import { Button } from "../../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { isTomorrow, untilDay } from "../../../../../ui/until-day";
import { ConfirmBox, ignoreRepeatedClick } from "../../sections/confirm-box/confirm-box";
import { ReasonEditor } from "./reason-editor";

const isComplete = (r: Pick<SpeakingReason, "label" | "applies">): boolean =>
  r.label.trim() !== "" && r.applies.trim() !== "";

/** What a reason says: when it applies and when not, what she does, and when she says it, with its end. */
function ReasonText({ reason, onKeep }: { reason: SpeakingReason; onKeep(): void }) {
  const { applies, skips, does, timing, readiness, until, once } = reason;
  const when = [
    t(`speaking_reasons.timing_${timing}`),
    readiness !== "normal" && t(`speaking_reasons.readiness_${readiness}`),
    until && t("speaking_reasons.until", { day: untilDay(until, Date.now()) }),
    once && t("speaking_reasons.once"),
  ].filter((part): part is string => Boolean(part));
  return (
    <dl className="yui-reason__says">
      {applies ? (
        <>
          <dt>{t("speaking_reasons.applies")}</dt>
          <dd>{applies}</dd>
        </>
      ) : null}
      {skips ? (
        <>
          <dt>{t("speaking_reasons.skips")}</dt>
          <dd>{skips}</dd>
        </>
      ) : null}
      {does ? (
        <>
          <dt>{t("speaking_reasons.does")}</dt>
          <dd>{does}</dd>
        </>
      ) : null}
      <dt>{t("speaking_reasons.timing")}</dt>
      <dd>
        {when.join(" · ")}{" "}
        {until || once ? (
          <Button variant="link" onClick={onKeep}>
            {t("speaking_reasons.keep")}
          </Button>
        ) : null}
      </dd>
    </dl>
  );
}

/** A reason the user turned down, until its day: why, while that day is tomorrow, and the way back. */
function RestLine({ until, onWake }: { until: string; onWake(): void }) {
  return (
    <p className="yui-reason__line">
      {isTomorrow(until, Date.now()) ? <span>{t("speaking_reasons.rests_why")} </span> : null}
      <Button variant="link" onClick={onWake}>
        {t("speaking_reasons.wake")}
      </Button>
    </p>
  );
}

interface ReasonRowProps {
  reason: SpeakingReason;
  /** The character's name, for her mark. */
  characterName: string;
  /** Added since the panel opened: it opens on its fields, and turns on by itself once it is filled in. */
  fresh: boolean;
  store: Pick<SpeakingReasonsSettingsStore, "updateReason">;
  onRemove(): void;
}

export function ReasonRow({ reason, characterName, fresh, store, onRemove }: ReasonRowProps) {
  const [view, setView] = useState<"text" | "editing" | "deleting">(fresh ? "editing" : "text");
  const row = useRef<HTMLDetailsElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // An edit that empties an on reason turns it back on when complete; a switch-off stays off.
  const resume = useRef(false);
  const switchedOff = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a row opens itself once, when it was just added.
  useLayoutEffect(() => {
    if (!fresh || !row.current) return;
    row.current.open = true;
    row.current.querySelector("input")?.focus();
  }, []);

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

  /** Back to the text, on the button that left it. */
  function back(button: "edit" | "delete"): void {
    flushSync(() => setView("text"));
    body.current?.querySelector<HTMLButtonElement>(`[data-act="${button}"]`)?.focus();
  }

  function wake(): void {
    flushSync(() => store.updateReason(reason.id, { rest_until: null }));
    row.current?.querySelector("summary")?.focus();
  }

  // A reason switched off has no day to come back on.
  const rest = reason.enabled ? reason.rest_until : undefined;
  const value = rest
    ? isTomorrow(rest, Date.now())
      ? t("speaking_reasons.rests")
      : t("speaking_reasons.rest_until", { day: untilDay(rest, Date.now()) })
    : reason.by === "agent"
      ? t("speaking_reasons.by_agent", { name: characterName })
      : undefined;

  return (
    <DisclosureRow
      ref={row}
      className="yui-reason"
      label={reason.label.trim() || t("speaking_reasons.new")}
      value={value}
      switch={{
        checked: reason.enabled,
        disabled: !isComplete(reason),
        onCheckedChange: (enabled) => {
          switchedOff.current = !enabled;
          resume.current = false;
          store.updateReason(reason.id, { enabled });
        },
      }}
    >
      <div className="yui-reason__body" ref={body} onClickCapture={ignoreRepeatedClick}>
        {rest && view === "text" ? <RestLine until={rest} onWake={wake} /> : null}
        {view === "editing" ? (
          <ReasonEditor reason={reason} onEdit={edit} onDone={() => back("edit")} />
        ) : (
          <ReasonText
            reason={reason}
            onKeep={() => store.updateReason(reason.id, { until: null, once: null })}
          />
        )}
        {view === "text" ? (
          <div className="yui-reason__actions">
            <Button size="sm" data-act="edit" onClick={() => setView("editing")}>
              {t("speaking_reasons.edit")}
            </Button>
            <Button size="sm" data-act="delete" onClick={() => setView("deleting")}>
              {t("speaking_reasons.delete")}
            </Button>
          </div>
        ) : null}
        {view === "deleting" ? (
          <ConfirmBox
            question={t("speaking_reasons.delete_question")}
            action={t("speaking_reasons.delete")}
            onConfirm={onRemove}
            onCancel={() => back("delete")}
          />
        ) : null}
      </div>
    </DisclosureRow>
  );
}
