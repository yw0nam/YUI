/** A "?" button that shows a short text on a press, on Base UI's Popover; focus moves to the text, so it is read out. */

import { Popover } from "@base-ui/react/popover";
import type { ReactNode } from "react";
import { Glyph } from "../../glyph/glyph";
import { HELP_PATHS, ICON_ATTRS } from "../../glyph/glyph-markup";
import { Button } from "../button/button";
import "./toggletip.css";

export interface ToggletipProps {
  /** Names the button and its text, such as "About greetings". */
  label: string;
  /** A sentence or two, with a link where one is needed. */
  children: ReactNode;
}

export function Toggletip({ label, children }: ToggletipProps) {
  return (
    <Popover.Root>
      <Popover.Trigger
        render={
          <Button variant="quiet" size="sm" iconOnly className="yui-toggletip" aria-label={label} />
        }
      >
        <Glyph attrs={ICON_ATTRS} paths={HELP_PATHS} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          className="yui-toggletip__pos"
          align="start"
          sideOffset={4}
          collisionPadding={8}
        >
          <Popover.Popup className="yui-toggletip__popup" aria-label={label}>
            <Popover.Description className="yui-toggletip__text">{children}</Popover.Description>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
