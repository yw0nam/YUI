/** Main-window bridge from Focus and break end notifications to the event bus; a bound window wires none. */

import type { EventBus } from "../../../dispatcher/core/event-bus";
import { MIN_MS } from "../../../settings/rest/rest-end";
import type { WindowActiveHours } from "../dispatcher/window-active-hours";

export function wireFocusEnded(deps: {
  bound: boolean;
  activeHours: Pick<WindowActiveHours, "subscribeFocusEnded" | "subscribeBreakEnded">;
  bus: Pick<EventBus, "push">;
  now?: () => number;
}): () => void {
  if (deps.bound) return () => {};
  const now = deps.now ?? Date.now;
  const push = (event_name: string, payload: Record<string, unknown>): void => {
    deps.bus.push({ source: "focus_source", event_name, ts: now(), dnd_override: true, payload });
  };
  const offs = [
    deps.activeHours.subscribeFocusEnded((event) =>
      push("focus.ended", {
        planned_min: event.plannedMinutes,
        elapsed_min: event.elapsedMinutes,
        ended_early: event.endedEarly,
        goal: event.goal,
        break_min: event.breakMinutes,
        focus_started_at: event.focusStartedAt,
      }),
    ),
    deps.activeHours.subscribeBreakEnded((event) =>
      push("focus.break_ended", {
        planned_min: event.plannedMinutes,
        goal: event.goal,
        expires_at: event.endsAt + MIN_MS,
      }),
    ),
  ];
  return () => {
    for (const off of offs) off();
  };
}
