/** Which pager arrow leads toward a page close to its deadline, drawn again as the next page crosses. */

import { useEffect, useReducer } from "react";
import type { AskWindowFrame } from "../../../../io/chat/tools/run/settings-request-frame";
import { waiting } from "./ask-window-store";

// An arrow takes the Danger dot while a page it leads to is under this many ms from its deadline.
const LOW_MS = 10_000;

/** Whether a waiting page before and after the shown one (`at`) is under 10 s from its deadline. */
export function useArrowAlerts(
  frames: AskWindowFrame[],
  at: number,
): { before: boolean; after: boolean } {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const time = Date.now();
  let wake = Number.POSITIVE_INFINITY;
  const low = frames.map((frame, i) => {
    if (i === at || !waiting(frame) || frame.expires_at === undefined) return false;
    const crosses = frame.expires_at - LOW_MS;
    if (crosses > time) wake = Math.min(wake, crosses);
    return crosses <= time;
  });
  useEffect(() => {
    if (wake === Number.POSITIVE_INFINITY) return;
    const timer = setTimeout(tick, wake - time + 1);
    return () => clearTimeout(timer);
  });
  return {
    before: low.slice(0, Math.max(at, 0)).some(Boolean),
    after: low.slice(at + 1).some(Boolean),
  };
}
