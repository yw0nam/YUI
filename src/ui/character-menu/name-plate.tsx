/** Her name plate and the attitude line under it: one block anchored above her head. */

import { clsx } from "clsx";
import { useLayoutEffect, useRef } from "react";
import type { Attitude } from "../../contract/types";
import { t } from "../i18n";
import { heartsEl, setHearts } from "../relation-icon/hearts";
import type { MenuAttitude } from "./menu-draw";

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
  out: boolean;
}

function AttitudeLine({ name, attitude, out }: AttitudeLineProps) {
  const host = useRef<HTMLSpanElement>(null);
  const hearts = useRef<HTMLElement | null>(null);
  // The hearts are a vanilla island: built once with the line, then morphed in place.
  useLayoutEffect(() => {
    const el = hearts.current;
    if (!el) {
      hearts.current = heartsEl(attitude);
      host.current?.prepend(hearts.current);
    } else if (el.dataset.attitude !== attitude) setHearts(el, attitude, { animate: true });
  }, [attitude]);
  return (
    <span
      ref={host}
      className={clsx("yui-cmenu__attitude", out && "is-out")}
      role="note"
      aria-label={label(name, attitude)}
    >
      <span className="yui-cmenu__attitude-word">{word(attitude)}</span>
    </span>
  );
}

interface NamePlateProps {
  name: string;
  /** Null drops the line while Relations are off. */
  attitude: MenuAttitude;
  top: number;
  /** The menu is leaving toward her chest. */
  out: boolean;
}

export function NamePlate({ name, attitude, top, out }: NamePlateProps) {
  return (
    <div className="yui-cmenu__plate" style={{ top: `${top}px` }}>
      <p className={clsx("yui-cmenu__name", out && "is-out")}>{name}</p>
      {attitude !== null && <AttitudeLine name={name} attitude={attitude} out={out} />}
    </div>
  );
}
