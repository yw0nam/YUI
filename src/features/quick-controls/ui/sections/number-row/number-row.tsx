/** A number row: label, sub and hint beside a NumberField and its unit slot. */

import "../../../../../ui/controls/number-field/number-field.css";
import { NumberField } from "../../../../../ui/controls/number-field";
import { Row } from "../../../../../ui/controls/row/row";

// concept-owner: number-row
export function NumberRow({
  id,
  label,
  sub,
  hint,
  min,
  max,
  placeholder,
  digits,
  disabled,
  unit,
  value,
  commit,
}: {
  id: string;
  label: string;
  sub?: string;
  hint?: string;
  min: number;
  /** No upper bound when left out. */
  max?: number;
  /** Shown while the field is empty. */
  placeholder?: string;
  /** The widest value's digit count; the field's default width holds three. */
  digits?: 4 | 5 | 7;
  /** Locks the field while its controlling switch is off. */
  disabled?: boolean;
  unit?: string;
  /** The field's value; null shows it empty. */
  value: number | null;
  /** The committed value: a blur after typing, Enter, or a step. */
  commit(value: number | null): void;
}) {
  const subId = sub ? `${id}-sub` : undefined;
  const hintId = hint ? `${id}-hint` : undefined;
  const describedBy = subId && hintId ? `${subId} ${hintId}` : (subId ?? hintId);

  return (
    <Row
      className={disabled ? "is-disabled" : undefined}
      htmlFor={id}
      label={label}
      sub={sub}
      subId={subId}
      detail={
        hint !== undefined ? (
          <span className="yui-row__sub" id={`${id}-hint`} role="status">
            {hint}
          </span>
        ) : null
      }
    >
      <NumberField
        id={id}
        value={value}
        min={min}
        max={max}
        placeholder={placeholder}
        digits={digits}
        disabled={disabled}
        describedBy={describedBy}
        onCommit={commit}
      >
        <span className="yui-num__unit">{unit}</span>
      </NumberField>
    </Row>
  );
}
