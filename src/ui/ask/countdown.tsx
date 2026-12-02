/** A card's time left until its deadline, ticking where the shown seconds change so the last tick lands on the deadline. */

import { useEffect, useReducer } from "react";
import { t } from "../i18n";
import { formatMmss, secondsLeft, untilNextSecond } from "./time-format";

// The time left takes the danger color under this many seconds.
const LOW_S = 10;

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

/** The time left as "m:ss", marked `is-low` under 10 s; hidden without a deadline. */
export function Countdown({ expiresAt }: { expiresAt: number | undefined }) {
  const s = useSecondsLeft(expiresAt);
  const low = s !== undefined && s < LOW_S;
  return (
    <span
      className={low ? "yui-ask-window__time is-low" : "yui-ask-window__time"}
      role="timer"
      hidden={s === undefined}
    >
      {s === undefined ? "" : t("ask.time_left", { time: formatMmss(s) })}
    </span>
  );
}
