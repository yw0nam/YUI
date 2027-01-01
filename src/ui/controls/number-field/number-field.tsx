/** A controlled number field on Base UI's NumberField: the caller labels it and owns the value. */

import { NumberField as BaseNumberField } from "@base-ui/react/number-field";
import type { ReactNode } from "react";
import { isImeComposing } from "../../ime/is-ime-composing";

const NO_GROUPING = { useGrouping: false } as const;

export interface NumberFieldProps {
  id: string;
  /** null shows an empty field. */
  value: number | null;
  min: number;
  /** No upper bound when left out. */
  max?: number;
  /** Shown while the field is empty. */
  placeholder?: string;
  /** The widest value's digit count, which sets the field's width; 3 when left out. */
  digits?: 4 | 5 | 7;
  /** Locks the field while its controlling switch is off. */
  disabled?: boolean;
  /** Ids of the row's sub-line or hint describing this field. */
  describedBy?: string;
  /** The committed value: a blur after typing, Enter, or a step. */
  onCommit(value: number | null): void;
  /** What sits after the input in the field box, such as a unit. */
  children?: ReactNode;
}

export function NumberField({
  id,
  value,
  min,
  max,
  placeholder,
  digits,
  disabled,
  describedBy,
  onCommit,
  children,
}: NumberFieldProps) {
  return (
    <BaseNumberField.Root
      id={id}
      className="yui-num"
      value={value}
      min={min}
      max={max}
      disabled={disabled}
      allowOutOfRange
      format={NO_GROUPING}
      onValueCommitted={(next) => onCommit(next)}
    >
      <BaseNumberField.Input
        className="yui-num-input"
        placeholder={placeholder}
        data-digits={digits}
        aria-describedby={describedBy}
        onKeyDown={(event) => {
          if (event.key === "Home" || event.key === "End") {
            // Base UI jumps to the bound and commits it; leave the caret move to the browser.
            event.preventBaseUIHandler();
            return;
          }
          if (event.key !== "Enter") return;
          if (isImeComposing(event.nativeEvent)) return;
          // Base UI commits on blur; keep the field focused after the commit.
          event.preventDefault();
          event.currentTarget.blur();
          event.currentTarget.focus({ preventScroll: true });
        }}
      />
      {children}
    </BaseNumberField.Root>
  );
}
