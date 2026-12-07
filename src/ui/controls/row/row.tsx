/** A settings row: label, optional sub and detail on the left, its control on the right. */

import type { ComponentProps, ReactNode } from "react";
import "./row.css";

type RowProps = {
  label: ReactNode;
  htmlFor?: string;
  /** The label element's id, for a control named by aria-labelledby. */
  labelId?: string;
  sub?: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
} & Omit<ComponentProps<"div">, "children">;

// concept-owner: settings-row
export function Row({
  label,
  htmlFor,
  labelId,
  sub,
  detail,
  children,
  className,
  ...rest
}: RowProps) {
  return (
    <div {...rest} className={className ? `yui-row ${className}` : "yui-row"}>
      <div className="yui-row__main">
        {htmlFor ? (
          <label className="yui-row__label" htmlFor={htmlFor} id={labelId}>
            {label}
          </label>
        ) : (
          <span className="yui-row__label" id={labelId}>
            {label}
          </span>
        )}
        {sub != null && sub !== false ? <span className="yui-row__sub">{sub}</span> : null}
        {detail}
      </div>
      {children}
    </div>
  );
}
