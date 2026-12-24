/** What is wrong now in one line, with its fix; what still works until then stands behind its question mark. */

import { clsx } from "clsx";
import type { ReactNode } from "react";
import { Toggletip } from "../../../../../ui/controls/toggletip/toggletip";
import { Icon } from "../../../../../ui/glyph/icon/icon";
import { t } from "../../../../../ui/i18n";
import "../../../../../ui/controls/check-line/check-line.css";

interface TroubleLineProps {
  text: string;
  /** It holds until the user acts; otherwise it passes by itself. */
  danger?: boolean;
  /** The one next step, as a link. */
  fix?: ReactNode;
  rest?: string;
  /** Whether the line itself announces to a screen reader; off where an outer live region does. */
  announce?: boolean;
}

export function TroubleLine({
  text,
  danger = false,
  fix,
  rest,
  announce = true,
}: TroubleLineProps) {
  return (
    <div className="yui-noticing__trouble">
      <div className={clsx("yui-noticing__box yui-check__fade", danger && "is-danger")}>
        <Icon name={danger ? "warn" : "focus"} size={20} />
        <b role={announce ? (danger ? "alert" : "status") : undefined}>{text}</b> {fix}{" "}
        {rest ? <Toggletip label={t("settings.about", { title: text })}>{rest}</Toggletip> : null}
      </div>
    </div>
  );
}
