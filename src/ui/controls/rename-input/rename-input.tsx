/** The inline name field of a list row: Enter and blur commit, Escape cancels, optional hint and error. */

import { useLayoutEffect, useRef, useState } from "react";
import { t } from "../../i18n";

export interface RenameInputProps {
  label: string;
  /** The row's class prefix: `yui-vrm`. */
  classPrefix: string;
  /** The i18n namespace of the field's aria label and key hints: `vrm`. */
  namespace: string;
  /** Returns whether the commit was taken; a refused one leaves the field open for a corrected name. */
  onCommit(label: string): boolean;
  onCancel(): void;
  /** Renders the radio tick placeholder before the field; true for asset radiogroups. */
  showTick?: boolean;
  /** Optional hint line rendered below the field. */
  hint?: string;
  /** Optional inline validation error rendered as an alert below the field. */
  error?: string | null;
  /** Optional callback fired when the input value changes. */
  onDraftChange?(value: string): void;
  /** When true, blurring with an unchanged trimmed value cancels instead of committing. */
  cancelUnchangedOnBlur?: boolean;
  /** The warning shown after the key hints for the typed name. */
  warnFor?(name: string): string | null;
}

export function RenameInput({
  label,
  classPrefix,
  namespace,
  onCommit,
  onCancel,
  showTick = true,
  hint,
  error,
  onDraftChange,
  cancelUnchangedOnBlur = false,
  warnFor,
}: RenameInputProps) {
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(label);
  // The blur that follows a commit or a cancel must not commit again.
  const done = useRef(false);
  useLayoutEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  function finish(commit: boolean): void {
    if (done.current) return;
    done.current = true;
    if (commit) {
      if (!onCommit(input.current!.value)) done.current = false;
    } else onCancel();
  }
  const warn = warnFor?.(typed);
  const fieldAndKeys = (
    <>
      {showTick && <span className={`${classPrefix}__tick`} aria-hidden="true" />}
      <span className="yui-input-wrap">
        <input
          ref={input}
          className="yui-ep-input"
          type="text"
          aria-label={t(`${namespace}.name_aria`)}
          aria-invalid={error ? "true" : undefined}
          defaultValue={label}
          onInput={(e) => {
            const next = e.currentTarget.value;
            setTyped(next);
            onDraftChange?.(next);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              finish(true);
            } else if (e.key === "Escape") {
              // Escape cancels the field only; it does not reach the panel's close.
              e.preventDefault();
              e.stopPropagation();
              finish(false);
            }
          }}
          onBlur={() => {
            if (cancelUnchangedOnBlur && input.current?.value.trim() === label) finish(false);
            else finish(true);
          }}
        />
      </span>
      <span className={`${classPrefix}__rename-hint`}>
        <kbd>Enter</kbd> {t(`${namespace}.rename_hint_save`)} · <kbd>Esc</kbd>{" "}
        {t(`${namespace}.rename_hint_cancel`)}
        {warn ? (
          <>
            {" · "}
            <span className={`${classPrefix}__overwrite-warn`}>{warn}</span>
          </>
        ) : null}
      </span>
    </>
  );

  if (showTick && !hint && !error) return fieldAndKeys;

  return (
    <>
      <div className={`${classPrefix}__rename-line`}>{fieldAndKeys}</div>
      {hint ? <p className={`${classPrefix}__rename-note`}>{hint}</p> : null}
      {error ? (
        <p className={`${classPrefix}__rename-error`} role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
