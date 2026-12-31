/** One more question before a delete, in the row that asked it: it starts on Cancel, and Escape answers Cancel without closing the window. */

import { type MouseEvent, useLayoutEffect, useRef } from "react";
import { Button } from "../../../../../ui/controls/button/button";
import { t } from "../../../../../ui/i18n";
import "./confirm-box.css";

/** Drops a double-click's second click: the question and what asked it draw their buttons in the same place. */
export function ignoreRepeatedClick(e: MouseEvent<HTMLElement>): void {
  if (e.detail <= 1) return;
  e.preventDefault();
  e.stopPropagation();
}

interface ConfirmBoxProps {
  question: string;
  note?: string;
  /** What the danger button does, a verb. */
  action: string;
  /** The delete runs: both answers are locked. */
  busy?: boolean;
  onConfirm(): void;
  onCancel(): void;
}

export function ConfirmBox({ question, note, action, busy, onConfirm, onCancel }: ConfirmBoxProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => cancel.current?.focus(), []);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset adds its own box
    <div
      className="yui-confirm-box"
      role="group"
      aria-label={question}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || busy) return;
        // The panel leaves a handled Escape alone.
        e.preventDefault();
        onCancel();
      }}
    >
      <p>
        <b>{question}</b>
        {note ? <span>{note}</span> : null}
      </p>
      <Button ref={cancel} size="sm" disabled={busy} onClick={onCancel}>
        {t("cue.confirm_cancel")}
      </Button>
      <Button variant="danger" size="sm" disabled={busy} onClick={onConfirm}>
        {action}
      </Button>
    </div>
  );
}
