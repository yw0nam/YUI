/** Main-window bridge from Focus and break end notifications to the event bus; a bound window wires none. */

import type { EventBus } from "../../../dispatcher/core/event-bus";
import { FOCUS_BREAK_MIN, MIN_MS } from "../../../settings/rest/rest-end";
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
        break_min: FOCUS_BREAK_MIN[`focus_${event.plannedMinutes}`],
        focus_started_at: event.focusStartedAt,
        expires_at: event.breakEndsAt,
      }),
    ),
    deps.activeHours.subscribeBreakEnded(({ choice, goal, endsAt }) =>
      push("focus.break_ended", {
        planned_min: choice === "focus_25" ? 25 : 50,
        goal,
        expires_at: endsAt + MIN_MS,
      }),
    ),
  ];
  return () => {
    for (const off of offs) off();
  };
}
