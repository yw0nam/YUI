/** The app's text and icon button. */

import { clsx } from "clsx";
import type { ComponentProps } from "react";
import "./button.css";

interface ButtonBaseProps extends ComponentProps<"button"> {
  /** `danger` names its action with a verb and never stands beside `primary`. */
  variant?: "soft" | "primary" | "outline" | "quiet" | "danger" | "link";
  size?: "md" | "sm";
}

/** An icon-only button has no text, so its type requires a label. */
export type ButtonProps = ButtonBaseProps &
  ({ iconOnly: true; "aria-label": string } | { iconOnly?: false });

// concept-owner: shared-button
export function Button({
  variant = "soft",
  size = "md",
  iconOnly,
  type = "button",
  className,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={clsx("yui-btn", className)}
      data-variant={variant}
      data-size={size}
      data-icon-only={iconOnly || undefined}
    />
  );
}
