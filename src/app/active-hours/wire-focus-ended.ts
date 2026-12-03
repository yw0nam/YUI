/** Main-window bridge from Focus end notifications to the event bus. */

import type { EventBus } from "../../dispatcher/core/event-bus";
import type { WindowActiveHours } from "./window-active-hours";

export function wireFocusEnded(_deps: {
  activeHours: Pick<WindowActiveHours, "subscribeFocusEnded">;
  bus: Pick<EventBus, "push">;
  now?: () => number;
}): () => void {
  return () => {};
}
