/** A settings row that opens its fields under it: its name, its value, a chevron, and optionally its switch. */

import { clsx } from "clsx";
import type { DisclosureProps } from "../disclosure";
import { Chevron } from "../disclosure/chevron";
import { Switch, type SwitchProps } from "../switch";
import "../row/row.css";
import "./disclosure-row.css";

export interface DisclosureRowProps extends DisclosureProps {
  /** What is set now, on one line; a long one ends in an ellipsis, but beside a held switch it shows in full. */
  value?: string;
  /** Marks a value that asks for the user; its words say so too. */
  tone?: "danger";
  /** The row's own on/off, named by `label`. */
  switch?: Omit<SwitchProps, "label">;
  /** Fires when the row opens or closes. */
  onToggle?(open: boolean): void;
}

export function DisclosureRow({
  label,
  value,
  tone,
  switch: rowSwitch,
  className,
  ref,
  onToggle,
  children,
}: DisclosureRowProps) {
  return (
    <div
      className={clsx("yui-disclosure-row", className)}
      data-off={rowSwitch && !rowSwitch.checked ? "" : undefined}
    >
      {/* First, so Tab reaches it before the open fields; a summary holds no control. */}
      {rowSwitch ? (
        <div className="yui-disclosure-row__switch">
          <Switch {...rowSwitch} label={label} />
        </div>
      ) : null}
      <details ref={ref} onToggle={onToggle ? (e) => onToggle(e.currentTarget.open) : undefined}>
        <summary className="yui-disclosure-row__head">
          <span className="yui-disclosure-row__text">
            <span className="yui-row__label">{label}</span>
            {value ? (
              <>
                {" "}
                <span
                  className={clsx("yui-disclosure-row__value", tone && `is-${tone}`)}
                  title={value}
                >
                  {value}
                </span>
              </>
            ) : null}
          </span>
          <Chevron />
        </summary>
        <div className="yui-disclosure-row__body">{children}</div>
      </details>
    </div>
  );
}
