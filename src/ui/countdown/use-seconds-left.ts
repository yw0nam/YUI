/** Re-renders as the seconds remaining to a deadline change. */

import { useEffect, useReducer } from "react";
import { secondsLeft, untilNextSecond } from "./time-format";

/** The whole seconds left until `expiresAt`, rendered again each time they change; undefined without a deadline. */
export function useSecondsLeft(expiresAt: number | undefined): number | undefined {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const seconds = expiresAt === undefined ? undefined : secondsLeft(expiresAt);
  useEffect(() => {
    if (expiresAt === undefined || seconds === undefined || seconds === 0) return;
    const timer = setTimeout(tick, untilNextSecond(expiresAt));
    return () => clearTimeout(timer);
  });
  return seconds;
}
