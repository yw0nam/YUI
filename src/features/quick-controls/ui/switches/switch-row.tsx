/** A controlled settings on/off row: label, optional icon, sub and detail beside a Switch. */

import type { ReactNode } from "react";
import { Row } from "../../../../ui/controls/row/row";
import { Switch } from "../../../../ui/controls/switch";

interface SwitchRowProps {
  label: ReactNode;
  icon?: ReactNode;
  sub?: ReactNode;
  detail?: ReactNode;
  /** A line across the whole row, under the label and the switch. */
  below?: ReactNode;
  ariaLabel: string;
  checked: boolean;
  onCheckedChange(next: boolean): void;
  disabled?: boolean;
  ariaDisabled?: boolean;
  /** The switch's class beside `yui-switch`. */
  className?: string;
}

// concept-owner: switch-row
export function SwitchRow({
  label,
  icon,
  sub,
  detail,
  below,
  ariaLabel,
  checked,
  onCheckedChange,
  disabled,
  ariaDisabled,
  className,
}: SwitchRowProps) {
  return (
    <Row
      label={
        <>
          {icon}
          {label}
        </>
      }
      sub={sub}
      detail={detail}
    >
      <Switch
        className={className}
        checked={checked}
        disabled={disabled}
        ariaDisabled={ariaDisabled}
        label={ariaLabel}
        onCheckedChange={onCheckedChange}
      />
      {below}
    </Row>
  );
}
