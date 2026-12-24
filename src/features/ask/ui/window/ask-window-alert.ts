/** Which pager arrow leads toward a page close to its deadline, drawn again as the next page crosses. */

import { useEffect, useReducer } from "react";
import type { AskWindowFrame } from "../../../../io/chat/tools/run/settings-request-frame";
import { waiting } from "./ask-window-store";
import { isLowTime, LOW_TIME_MS } from "./low-time";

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
    const crosses = frame.expires_at - LOW_TIME_MS;
    if (crosses >= time) wake = Math.min(wake, crosses);
    return isLowTime(frame.expires_at, time);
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
