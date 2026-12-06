/** Main-window bridge from Focus end notifications to the event bus; a bound window wires none. */

import type { EventBus } from "../../../dispatcher/core/event-bus";
import type { WindowActiveHours } from "../dispatcher/window-active-hours";

export function wireFocusEnded(deps: {
  bound: boolean;
  activeHours: Pick<WindowActiveHours, "subscribeFocusEnded">;
  bus: Pick<EventBus, "push">;
  now?: () => number;
}): () => void {
  if (deps.bound) return () => {};
  const now = deps.now ?? Date.now;
  return deps.activeHours.subscribeFocusEnded((event) => {
    deps.bus.push({
      source: "focus_source",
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
