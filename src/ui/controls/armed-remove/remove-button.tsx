/** The two-step remove button: a quiet icon that arms into a danger text button, keeping the focus it had. */

import { clsx } from "clsx";
import { type MouseEvent, useLayoutEffect, useRef } from "react";
import { Glyph } from "../../glyph/glyph";
import { ICON_ATTRS, REMOVE_PATHS } from "../../glyph/glyph-markup";
import { Button } from "../button/button";
import { Tip } from "../tooltip";

export interface RemoveButtonProps {
  armed: boolean;
  /** `useArmedRemove`'s key: arming remounts the button, so a hint open on the old one closes. */
  armKey: number;
  className: string;
  /** The hint and the accessible name at rest. */
  label: string;
  ariaLabel?: string;
  /** The armed button's text, and its accessible name. */
  confirmLabel: string;
  confirmAriaLabel: string;
  disabled: boolean;
  onClick(event: MouseEvent<HTMLButtonElement>): void;
}

export function RemoveButton({
  armed,
  armKey,
  className,
  label,
  ariaLabel = label,
  confirmLabel,
  confirmAriaLabel,
  disabled,
  onClick,
}: RemoveButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  const hadFocus = useRef(false);
  useLayoutEffect(() => {
    if (armed && hadFocus.current) button.current?.focus();
    hadFocus.current = false;
  }, [armed]);

  const look = armed
    ? ({ variant: "danger" } as const)
    : ({ variant: "quiet", iconOnly: true } as const);
  return (
    <Tip key={armKey} text={armed ? confirmLabel : label}>
      <Button
        {...look}
        size="sm"
        ref={button}
        className={clsx(className, armed && "is-armed")}
        aria-label={armed ? confirmAriaLabel : ariaLabel}
        disabled={disabled}
        onClick={(event) => {
          hadFocus.current = !armed && document.activeElement === event.currentTarget;
          onClick(event);
        }}
      >
        {armed ? confirmLabel : <Glyph attrs={ICON_ATTRS} paths={REMOVE_PATHS} />}
      </Button>
    </Tip>
  );
}
