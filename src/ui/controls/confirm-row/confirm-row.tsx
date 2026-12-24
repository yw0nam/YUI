/** An inline confirm row: a question, then Cancel and the danger action, with Cancel focused while it shows. */

import { type ReactNode, useLayoutEffect, useRef } from "react";
import { Button } from "../button/button";

export interface ConfirmRowProps {
  /** The question the row asks. */
  question: ReactNode;
  /** The action's label, drawn as the danger button. */
  confirmLabel: ReactNode;
  /** The cancel button's label, drawn first. */
  cancelLabel: ReactNode;
  onConfirm(): void;
  onCancel(): void;
  /** Applied to the row beside `yui-confirm`. */
  className?: string;
  /** The group's accessible name; omitted, the row keeps no group role. */
  label?: string;
  /** Hidden while false keeps the row in the DOM; Cancel takes the focus whenever it shows. */
  hidden?: boolean;
  confirmClassName?: string;
  cancelClassName?: string;
  confirmTestId?: string;
  cancelTestId?: string;
}

export function ConfirmRow({
  question,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  className,
  label,
  hidden = false,
  confirmClassName,
  cancelClassName,
  confirmTestId,
  cancelTestId,
}: ConfirmRowProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  // Cancel takes the focus when the row shows, so the safe answer is the one a keyboard user lands on.
  useLayoutEffect(() => {
    if (!hidden) cancelRef.current?.focus({ preventScroll: true });
  }, [hidden]);

  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a labelled confirm is a group; without one it keeps no role
    <div
      className={className ? `yui-confirm ${className}` : "yui-confirm"}
      hidden={hidden}
      role={label ? "group" : undefined}
      aria-label={label}
    >
      <span className="yui-confirm__q">{question}</span>
      <span className="yui-confirm__btns">
        <Button
          ref={cancelRef}
          size="sm"
          className={cancelClassName}
          data-testid={cancelTestId}
          onClick={onCancel}
        >
          {cancelLabel}
        </Button>
        <Button
          variant="danger"
          size="sm"
          className={confirmClassName}
          data-testid={confirmTestId}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </span>
    </div>
  );
}
