/** A card's time left until its deadline, ticking where the shown seconds change so the last tick lands on the deadline. */

import clsx from "clsx";
import { formatMmss } from "../../../../ui/countdown/time-format";
import { useSecondsLeft } from "../../../../ui/countdown/use-seconds-left";
import { t } from "../../../../ui/i18n";

// The time left takes the danger color under this many seconds.
const LOW_S = 10;

interface CountdownProps {
  expiresAt: number | undefined;
}

/** The time left as "m:ss", marked `is-low` under 10 s; hidden without a deadline. */
export function Countdown({ expiresAt }: CountdownProps) {
  const s = useSecondsLeft(expiresAt);
  const low = s !== undefined && s < LOW_S;
  return (
    <span
      className={clsx("yui-ask-window__time", low && "is-low")}
      role="timer"
      hidden={s === undefined}
    >
      {s === undefined ? "" : t("ask.time_left", { time: formatMmss(s) })}
    </span>
  );
}
