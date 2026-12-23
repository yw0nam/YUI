/** One editable `client_context` wording row with raw draft preservation and `{{var}}` chips. */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { findUnknownPlaceholders } from "../../../../dispatcher/backend/context-wording";
import type {
  ContextWordingField,
  ContextWordingKey,
} from "../../../../settings/backend/context-wording-settings";
import { Button } from "../../../../ui/controls/button/button";
import { t } from "../../../../ui/i18n";

interface WordingRowProps {
  field: ContextWordingField;
  storedValue: string | undefined;
  onChangeField: (key: ContextWordingKey, value: string) => void;
  onResetField: (key: ContextWordingKey) => void;
}

export function WordingRow({ field, storedValue, onChangeField, onResetField }: WordingRowProps) {
  const [draft, setDraft] = useState<string>(() => storedValue ?? "");
  // Tracks the last trimmed value we sent so our own store echo keeps the raw draft intact.
  const lastCommittedRef = useRef<string | undefined>(storedValue);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingSelectionRef = useRef<number | null>(null);

  useEffect(() => {
    if (storedValue === lastCommittedRef.current) return;
    lastCommittedRef.current = storedValue;
    setDraft(storedValue ?? "");
  }, [storedValue]);

  useLayoutEffect(() => {
    const pos = pendingSelectionRef.current;
    if (pos === null) return;
    pendingSelectionRef.current = null;
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(pos, pos);
  });

  const label = t(`devtools.advanced.wording_field_${field.key}`);
  const inputId = `devtools-wording-${field.key}`;
  const labelId = `${inputId}-label`;
  const isEdited = storedValue !== undefined;
  const unknown = findUnknownPlaceholders(draft, field.variables);

  const commitDraft = (next: string): void => {
    setDraft(next);
    const trimmed = next.trim();
    const nextStored = trimmed === "" || trimmed === field.defaultTemplate ? undefined : trimmed;
    lastCommittedRef.current = nextStored;
    if (nextStored !== storedValue) {
      onChangeField(field.key, next);
    }
  };

  const handleChipClick = (variable: string): void => {
    const el = textareaRef.current;
    const token = `{{${variable}}}`;
    const start = el && typeof el.selectionStart === "number" ? el.selectionStart : draft.length;
    const end = el && typeof el.selectionEnd === "number" ? el.selectionEnd : draft.length;
    const needsLeadingSpace = start > 0 && !/\s$/.test(draft.slice(0, start));
    const insert = (needsLeadingSpace ? " " : "") + token;
    const next = draft.slice(0, start) + insert + draft.slice(end);
    pendingSelectionRef.current = start + insert.length;
    commitDraft(next);
  };

  return (
    <fieldset className="yui-context-wording__row" aria-labelledby={labelId}>
      <div className="yui-context-wording__row-top">
        <label id={labelId} className="yui-context-wording__row-label" htmlFor={inputId}>
          {label}
        </label>
        {isEdited && (
          <span className="yui-context-wording__tag">{t("devtools.advanced.wording_edited")}</span>
        )}
        {isEdited && (
          <Button
            variant="link"
            className="yui-context-wording__reset"
            onClick={() => {
              lastCommittedRef.current = undefined;
              setDraft("");
              onResetField(field.key);
              textareaRef.current?.focus();
            }}
          >
            {t("devtools.advanced.wording_reset_row")}
          </Button>
        )}
      </div>

      <div className="yui-context-wording__prefix">
        <span>{t("devtools.advanced.wording_locked_prefix")}</span>
        <span className="yui-context-wording__lock">{field.lockedPrefix.trimEnd()}</span>
      </div>

      <textarea
        ref={textareaRef}
        id={inputId}
        className="yui-textarea yui-textarea--short yui-context-wording__textarea"
        rows={2}
        placeholder={field.placeholderKey ? t(field.placeholderKey) : field.defaultTemplate}
        spellCheck={false}
        value={draft}
        onChange={(event) => commitDraft(event.target.value)}
      />

      {field.variables.length > 0 && (
        <div className="yui-context-wording__chips">
          <span className="yui-context-wording__chips-label">
            {t("devtools.advanced.wording_vars")}
          </span>
          {field.variables.map((variable) => {
            const token = `{{${variable}}}`;
            return (
              <button
                key={variable}
                type="button"
                className="yui-context-wording__chip"
                aria-label={t("devtools.advanced.wording_insert_chip_aria", { token, label })}
                onClick={() => handleChipClick(variable)}
              >
                {token}
              </button>
            );
          })}
        </div>
      )}

      {unknown.length > 0 && (
        <p className="yui-context-wording__warn" role="status">
          {field.variables.length > 0
            ? t("devtools.advanced.wording_unknown_warn", {
                tokens: unknown.join(", "),
                available: field.variables.map((v) => `{{${v}}}`).join(", "),
              })
            : t("devtools.advanced.wording_unknown_warn_none", {
                tokens: unknown.join(", "),
              })}
        </p>
      )}
    </fieldset>
  );
}
