/** One text of the card: its label over a text area that follows the store while the user is not typing in it. */

import { type ReactNode, useLayoutEffect, useRef } from "react";
import { CARD_FIELD_MAX_LEN } from "../../../../../config/validators/persona/types";
import { setValue } from "../../sections/set-value/set-value";
import type { CardTextField } from "./card-edit";
import "./card-rows.css";

interface CardFieldProps {
  id: string;
  label: string;
  /** The card field it writes; absent on a greeting of the list. */
  field?: CardTextField;
  value: string;
  rows: number;
  sub?: string;
  disabled: boolean;
  onEdit(value: string): void;
  /** A control at the label's right. */
  action?: ReactNode;
}

export function CardField({
  id,
  label,
  field,
  value,
  rows,
  sub,
  disabled,
  onEdit,
  action,
}: CardFieldProps) {
  const text = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    setValue(text.current, value);
  });
  return (
    <div className="yui-stack yui-card-field">
      <div className="yui-card-field__head">
        <label className="yui-input-row__label" htmlFor={id}>
          {label}
        </label>
        {action}
      </div>
      <textarea
        ref={text}
        className="yui-textarea"
        id={id}
        data-card-field={field}
        spellCheck={false}
        rows={rows}
        maxLength={CARD_FIELD_MAX_LEN}
        disabled={disabled}
        onInput={(e) => onEdit(e.currentTarget.value)}
        onBlur={() => setValue(text.current, value)}
      />
      {sub ? <p className="yui-row__sub">{sub}</p> : null}
    </div>
  );
}
