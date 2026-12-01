/** Her name plate and the attitude line under it: one block anchored above her head. */

import type { Attitude } from "../../contract/types";
import { t } from "../i18n";
import { heartsEl, setHearts } from "../relation-icon/hearts";

export type MenuAttitude = Attitude | "none" | null;

export interface NamePlate {
  /** The block's element, attached to the menu once. */
  readonly el: HTMLElement;
  /** Sets her name and the line, morphing the hearts in place; null drops the line. */
  update(name: string, attitude: MenuAttitude, top: number): void;
}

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

export function createNamePlate(): NamePlate {
  const el = document.createElement("div");
  el.className = "yui-cmenu__plate";
  const name = document.createElement("p");
  name.className = "yui-cmenu__name";
  el.append(name);

  /** Sets the line to `attitude`, or removes it while Relations are off. */
  function drawLine(attitude: MenuAttitude, who: string): void {
    const line = el.querySelector<HTMLElement>(".yui-cmenu__attitude");
    if (attitude === null) {
      line?.remove();
      return;
    }
    const text = word(attitude);
    const accessible = label(who, attitude);
    if (line) {
      const hearts = line.querySelector<HTMLElement>(".yui-hearts")!;
      if (hearts.dataset.attitude !== attitude) setHearts(hearts, attitude, { animate: true });
      line.querySelector(".yui-cmenu__attitude-word")!.textContent = text;
      line.setAttribute("aria-label", accessible);
      return;
    }
    const next = document.createElement("span");
    next.className = "yui-cmenu__attitude";
    next.setAttribute("role", "note");
    next.setAttribute("aria-label", accessible);
    const lineWord = document.createElement("span");
    lineWord.className = "yui-cmenu__attitude-word";
    lineWord.textContent = text;
    next.append(heartsEl(attitude), lineWord);
    el.append(next);
  }

  return {
    el,
    update(who, attitude, top) {
      name.textContent = who;
      el.style.setProperty("top", `${top}px`);
      drawLine(attitude, who);
    },
  };
}
