/** A card's time left until its deadline, ticking where the shown seconds change so the last tick lands on the deadline. */

import clsx from "clsx";
import { formatMmss } from "../../../../ui/countdown/time-format";
import { useSecondsLeft } from "../../../../ui/countdown/use-seconds-left";
import { Icon } from "../../../../ui/glyph/icon/icon";
import { t } from "../../../../ui/i18n";
import { isLowTime } from "./low-time";

interface CountdownProps {
  expiresAt: number | undefined;
}

/** The time left as "m:ss", marked `is-low` under 10 s; nothing without a deadline. */
export function Countdown({ expiresAt }: CountdownProps) {
  const s = useSecondsLeft(expiresAt);
  if (s === undefined || expiresAt === undefined) return null;
  const low = isLowTime(expiresAt, Date.now());
  return (
    <span className={clsx("yui-ask-window__time", low && "is-low")} role="timer">
      {low && <Icon name="warn" size={18} />}
      {t("ask.time_left", { time: formatMmss(s) })}
    </span>
  );
}
