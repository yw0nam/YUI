/** One cue row: its line with the delete confirm, which the speaking reasons share, and the editor. */

import "../../../../../ui/controls/number-field/number-field.css";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Cue, createCueListSettings } from "../../../../../settings/cues/cue-list-settings";
import { Button } from "../../../../../ui/controls/button/button";
import { Switch } from "../../../../../ui/controls/switch";
import { Glyph } from "../../../../../ui/glyph/glyph";
import { BOLD_ICON_ATTRS, CHEVRON_PATHS, CROSS_PATHS } from "../../../../../ui/glyph/glyph-markup";
import { t } from "../../../../../ui/i18n";
import { setValue } from "../../sections/set-value/set-value";

export type CueTrigger<C extends Cue> = {
  kind: "time" | "minutes";
  field: Exclude<keyof C, keyof Cue>;
};

export type CueStore<C extends Cue> = Pick<
  ReturnType<typeof createCueListSettings<C>>,
  "addCue" | "updateCue" | "removeCue"
>;

interface CueLineProps {
  name: string;
  preview: ReactNode;
  /** A further line under the preview. */
  mark?: ReactNode;
  expanded: boolean;
  onToggle(): void;
  /** What stands between the name and the switch. */
  trigger?: ReactNode;
  enabled: boolean;
  switchLabel: string;
  switchDisabled?: boolean;
  onEnabledChange(enabled: boolean): void;
  deleteLabel: string;
  deleteQuestion: string;
  onDelete(): void;
}

/** A row's collapsed line (toggle, trigger, switch, ×) over its delete confirm, which starts on Cancel. */
export function CueLine({
  name,
  preview,
  mark,
  expanded,
  onToggle,
  trigger,
  enabled,
  switchLabel,
  switchDisabled,
  onEnabledChange,
  deleteLabel,
  deleteQuestion,
  onDelete,
}: CueLineProps) {
  const [confirming, setConfirming] = useState(false);
  const del = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  return (
    <>
      <div className="yui-cue__collapsed">
        <button
          type="button"
          className="yui-cue__label"
          data-testid="cue-toggle"
          aria-expanded={expanded}
          onClick={onToggle}
        >
          <span className="yui-cue__chevron" aria-hidden="true">
            <Glyph attrs={BOLD_ICON_ATTRS} paths={CHEVRON_PATHS} />
          </span>
          <span className="yui-cue__name">{name}</span>
          {preview}
          {mark}
        </button>
        {trigger}
        <Switch
          checked={enabled}
          disabled={switchDisabled}
          label={switchLabel}
          onCheckedChange={onEnabledChange}
        />
        <Button
          ref={del}
          variant="quiet"
          size="sm"
          iconOnly
          className="yui-cue__delete"
          aria-label={deleteLabel}
          data-testid="cue-delete"
          hidden={confirming}
          onClick={() => {
            flushSync(() => setConfirming(true));
            cancel.current?.focus();
          }}
        >
          <Glyph attrs={BOLD_ICON_ATTRS} paths={CROSS_PATHS} />
        </Button>
      </div>
      <div className="yui-confirm" hidden={!confirming}>
        <span className="yui-confirm__q">{deleteQuestion}</span>
        <Button variant="danger" size="sm" data-testid="cue-delete-confirm" onClick={onDelete}>
          {t("cue.confirm_go")}
        </Button>
        <Button
          ref={cancel}
          size="sm"
          data-testid="cue-delete-cancel"
          onClick={() => {
            flushSync(() => setConfirming(false));
            del.current?.focus();
          }}
        >
          {t("cue.confirm_cancel")}
        </Button>
      </div>
    </>
  );
}

export function CueRow<C extends Cue>({
  cue,
  store,
  trigger,
}: {
  cue: C;
  store: CueStore<C>;
  trigger: CueTrigger<C>;
}) {
  const [expanded, setExpanded] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const minutes = trigger.kind === "minutes";

  // Fields are uncontrolled: each render writes the entry onto every field the user is not typing in.
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const at = String(cue[trigger.field] ?? "");
    for (const f of el.querySelectorAll<HTMLInputElement>(".yui-time-input, .yui-num-input")) {
      setValue(f, at);
    }
    setValue(el.querySelector<HTMLInputElement>(".yui-cue__name-input"), cue.label);
    setValue(el.querySelector<HTMLTextAreaElement>(".yui-cue__ctx-textarea"), cue.context);
  });

  const field = (timeAria: string, testId?: string) =>
    minutes ? (
      <input
        type="number"
        className="yui-num-input"
        min={1}
        max={999}
        aria-label={t("cue.minutes_aria")}
        data-testid={testId}
      />
    ) : (
      <input type="time" className="yui-time-input" aria-label={timeAria} data-testid={testId} />
    );

  let className = "yui-cue";
  if (!cue.enabled) className += " yui-cue--off";
  if (expanded) className += " yui-cue--expanded";

  return (
    <div className={className} data-testid="cue-row" data-cue-id={cue.id} ref={row}>
      <CueLine
        name={cue.label}
        preview={
          <span className="yui-cue__ctx-preview" data-testid="cue-ctx-preview">
            {cue.context}
          </span>
        }
        expanded={expanded}
        onToggle={() => setExpanded(!expanded)}
        trigger={
          <div className="yui-cue__trigger">
            {minutes && <span className="yui-cue__minutes-label">{t("cue.minutes_word")}</span>}
            {field(t("cue.time_aria"), "cue-trigger-input")}
            {minutes && (
              <span className="yui-num__unit" data-testid="cue-minutes-suffix">
                {t("cue.minutes_suffix")}
              </span>
            )}
          </div>
        }
        enabled={cue.enabled}
        switchLabel={t("cue.toggle_aria", { name: cue.label || t("cue.toggle_fallback") })}
        onEnabledChange={(enabled) =>
          store.updateCue(cue.id, { enabled } as Partial<Omit<C, "id">>)
        }
        deleteLabel={t("cue.delete")}
        deleteQuestion={t("cue.confirm_q")}
        onDelete={() => store.removeCue(cue.id)}
      />
      <div className="yui-cue__editor">
        <div className="yui-cue__ed-row">
          <span className="yui-cue__ed-label">{t("cue.name_label")}</span>
          <input type="text" className="yui-cue__name-input" aria-label={t("cue.name_aria")} />
        </div>
        <div className="yui-cue__ed-row">
          <span className="yui-cue__ed-label">
            {t(minutes ? "cue.minutes_word" : "cue.time_aria")}
          </span>
          {field(t("cue.greeting_time_aria"))}
          {minutes && <span className="yui-num__unit">{t("cue.minutes_suffix")}</span>}
        </div>
        <div className="yui-cue__ctx-wrap">
          <span className="yui-cue__ctx-label">{t("cue.ctx_label")}</span>
          <textarea
            className="yui-cue__ctx-textarea"
            rows={3}
            aria-label={t("cue.ctx_aria")}
            placeholder={t("cue.ctx_placeholder")}
          />
        </div>
      </div>
    </div>
  );
}
