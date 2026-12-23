/** The Mood on the stage's plate: its label, and a button that opens the reason when there is one. */

import { Popover } from "@base-ui/react/popover";
import type { RefObject } from "react";
import { Glyph } from "../../../../ui/glyph/glyph";
import { CHEVRON_PATHS, SMALL_CHEVRON_ATTRS } from "../../../../ui/glyph/glyph-markup";

interface MoodTagProps {
  label: string;
  /** Empty when she gave none. */
  reason: string;
  /** The stage's foot, which the reason opens beside. */
  anchor: RefObject<HTMLElement | null>;
}

export function MoodTag({ label, reason, anchor }: MoodTagProps) {
  const text = <span className="yui-settings-stage__mood-label">{label}</span>;
  if (!reason) return <span className="yui-settings-stage__mood">{text}</span>;
  return (
    <Popover.Root>
      <Popover.Trigger
        className="yui-settings-stage__mood yui-settings-stage__mood--btn"
        aria-label={`${label}, ${reason}`}
      >
        {text}
        <Glyph attrs={SMALL_CHEVRON_ATTRS} paths={CHEVRON_PATHS} />
      </Popover.Trigger>
      {/* Anchored to the whole foot, so the popup clears the docked pet window. */}
      <Popover.Portal>
        <Popover.Positioner
          className="yui-settings-stage__mood-pos"
          anchor={anchor}
          side="right"
          align="end"
          sideOffset={8}
          collisionPadding={8}
          collisionAvoidance={{ side: "none", align: "shift", fallbackAxisSide: "none" }}
        >
          <Popover.Popup className="yui-settings-stage__mood-pop">
            <Popover.Title className="yui-settings-stage__mood-pop-title">{label}</Popover.Title>
            <Popover.Description className="yui-settings-stage__mood-pop-reason">
              {reason}
            </Popover.Description>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
