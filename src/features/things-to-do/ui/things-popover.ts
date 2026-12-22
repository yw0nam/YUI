/** Things to do popover anchored to the text input's leading button. */

import type { ThingsAvailability, ThingsPick } from "../../../io/bridge/message/things";
import type { PopoverHost } from "../../../ui/surfaces/popover-host";

export interface ThingsPopoverDeps {
  host: PopoverHost;
  onPick(pick: ThingsPick): void;
  /** Calls `onBlur` each time the window loses focus; resolves to the unlisten. */
  onWindowBlur(onBlur: () => void): Promise<() => void>;
}

export interface ThingsPopover {
  open(): void;
  setAvailability(value: ThingsAvailability): void;
  dispose(): void;
}

export function createThingsPopover(_deps: ThingsPopoverDeps): ThingsPopover {
  return {
    open() {},
    setAvailability() {},
    dispose() {},
  };
}
