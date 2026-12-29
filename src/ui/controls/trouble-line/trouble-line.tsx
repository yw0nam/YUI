/** What is wrong now in one line, with its fix; what still works until then stands behind its question mark. */

import { clsx } from "clsx";
import type { ReactNode } from "react";
import { Icon } from "../../glyph/icon/icon";
import { Toggletip } from "../toggletip/toggletip";
import "../check-line/check-line.css";
import "./trouble-line.css";

type TroubleLineRest =
  | {
      rest: string;
      /** Accessible name of the `?` button and its popup when `rest` is shown. */
      restLabel: string;
    }
  | {
      rest?: undefined;
      restLabel?: undefined;
    };

export type TroubleLineProps = {
  text: string;
  /** It holds until the user acts; otherwise it passes by itself. */
  danger?: boolean;
  /** The one next step, as a link. */
  fix?: ReactNode;
  /** Whether the line itself announces to a screen reader; off where an outer live region does. */
  announce?: boolean;
} & TroubleLineRest;

export function TroubleLine({
  text,
  danger = false,
  fix,
  rest,
  restLabel,
  announce = true,
}: TroubleLineProps) {
  return (
    <div className="yui-trouble-line">
      <div className={clsx("yui-trouble-line__box yui-check__fade", danger && "is-danger")}>
        <Icon name={danger ? "warn" : "focus"} size={20} />
        <b role={announce ? (danger ? "alert" : "status") : undefined}>{text}</b>
        {fix || rest ? (
          <>
            {" "}
            <span className="yui-trouble-line__actions">
              {fix}
              {rest ? (
                <>
                  {" "}
                  <Toggletip label={restLabel}>{rest}</Toggletip>
                </>
              ) : null}
            </span>
          </>
        ) : null}
      </div>
    </div>
  );
}
