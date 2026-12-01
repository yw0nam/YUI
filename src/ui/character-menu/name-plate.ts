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
  /** Drops the line so the next open draws it without a morph. */
  reset(): void;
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
  let line: { el: HTMLElement; hearts: HTMLElement; word: HTMLElement } | null = null;

  /** Sets the line to `attitude`, or removes it while Relations are off. */
  function drawLine(attitude: MenuAttitude, who: string): void {
    if (attitude === null) {
      line?.el.remove();
      line = null;
      return;
    }
    const text = word(attitude);
    const accessible = label(who, attitude);
    if (line) {
      if (line.hearts.dataset.attitude !== attitude)
        setHearts(line.hearts, attitude, { animate: true });
      line.word.textContent = text;
      line.el.setAttribute("aria-label", accessible);
      return;
    }
    const lineEl = document.createElement("span");
    lineEl.className = "yui-cmenu__attitude";
    lineEl.setAttribute("role", "note");
    lineEl.setAttribute("aria-label", accessible);
    const hearts = heartsEl(attitude);
    const lineWord = document.createElement("span");
    lineWord.className = "yui-cmenu__attitude-word";
    lineWord.textContent = text;
    lineEl.append(hearts, lineWord);
    el.append(lineEl);
    line = { el: lineEl, hearts, word: lineWord };
  }

  return {
    el,
    update(who, attitude, top) {
      name.textContent = who;
      el.style.setProperty("top", `${top}px`);
      drawLine(attitude, who);
    },
    reset() {
      line?.el.remove();
      line = null;
    },
  };
}
