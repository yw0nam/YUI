/** Message window's Things to do: its input's leading button and the popover that sends picks to the pet window. */

import type { ThingsPick } from "../../../io/bridge/message/things";
import { listenCurrentWindowBlur } from "../../../io/window/current-window";
import type { PopoverHost } from "../../../ui/surfaces/popover-host";
import { createThingsPopover, type ThingsPopover } from "../ui/things-popover";

export function wireMessageThings(deps: {
  host: PopoverHost;
  emitPick(pick: ThingsPick): void;
}): ThingsPopover {
  return createThingsPopover({
    host: deps.host,
    onPick: deps.emitPick,
    onWindowBlur: listenCurrentWindowBlur,
  });
}
