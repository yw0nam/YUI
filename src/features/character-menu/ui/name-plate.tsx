/** Her name plate and the attitude line under it: one block anchored above her head. */

import { clsx } from "clsx";
import { useLayoutEffect } from "react";
import type { Attitude } from "../../../contract/types";
import { t } from "../../../ui/i18n";
import { heartsEl, setHearts } from "../../../ui/relation-icon/hearts";
import { usePrepended } from "../../../ui/use-prepended/use-prepended";
import type { MenuAttitude, PlateBeside } from "./menu-draw";

const word = (attitude: Attitude | "none"): string =>
  t(attitude === "none" ? "relations.not_rated" : `relation.attitude.${attitude}`);

/** The line's accessible name, in the reasons card's words: "Yui: warm to you". */
const label = (name: string, attitude: Attitude | "none"): string =>
  attitude === "none"
    ? t("relation.line_none", { name, attitude: word(attitude) })
    : t("relation.card_head", {
        subject: name,
        attitude: word(attitude),
        target: t("relation.to_you"),
      });

interface AttitudeLineProps {
  name: string;
  attitude: Attitude | "none";
}

function AttitudeLine({ name, attitude }: AttitudeLineProps) {
  // The hearts are a vanilla island: built once with the line, then morphed in place.
  const { host, el: hearts } = usePrepended<HTMLSpanElement>(() => heartsEl(attitude), []);
  useLayoutEffect(() => {
    const el = hearts.current;
    if (el && el.dataset.attitude !== attitude) setHearts(el, attitude, { animate: true });
  }, [attitude, hearts]);
  return (
    <span ref={host} className="yui-cmenu__attitude" role="note" aria-label={label(name, attitude)}>
      <span className="yui-cmenu__attitude-word">{word(attitude)}</span>
    </span>
  );
}

interface NamePlateProps {
  name: string;
  /** Null drops the line while Relations are off. */
  attitude: MenuAttitude;
  /** Where a column stands right beside it, which it keeps clear of. */
  beside: PlateBeside;
  top: number;
  /** The menu is leaving toward her chest. */
  out: boolean;
}

export function NamePlate({ name, attitude, beside, top, out }: NamePlateProps) {
  return (
    <div
      className={clsx(
        "yui-cmenu__plate",
        beside !== "none" && `yui-cmenu__plate--${beside}`,
        out && "is-out",
      )}
      style={{ top: `${top}px` }}
    >
      <p className="yui-cmenu__name" title={name}>
        {name}
      </p>
      {attitude !== null && <AttitudeLine name={name} attitude={attitude} />}
    </div>
  );
}
