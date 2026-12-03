/** Main-window bridge from Focus end notifications to the event bus. */

import type { BusEnvelope, EventBus } from "../../dispatcher/core/event-bus";
import type { WindowActiveHours } from "./window-active-hours";

export function wireFocusEnded(deps: {
  activeHours: Pick<WindowActiveHours, "subscribeFocusEnded">;
  bus: Pick<EventBus, "push">;
  now?: () => number;
}): () => void {
  const now = deps.now ?? Date.now;
  return deps.activeHours.subscribeFocusEnded((event) => {
    deps.bus.push({
      source: "focus_source" as BusEnvelope["source"],
      event_name: "focus.ended",
      ts: now(),
      dnd_override: true,
      payload: {
        planned_min: event.plannedMinutes,
        elapsed_min: event.elapsedMinutes,
        ended_early: event.endedEarly,
      },
    });
  });
}
