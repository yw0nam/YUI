/** The relation chip's atoms: the direction mark of a change, its age text, and the one-shot animation restart. */

import { t } from "../../../i18n";

const svg = (d: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const CHEVRON_SVG = svg('<path d="M6 9l6 6 6-6"/>');
const UP_SVG = svg('<path d="M6 15l6-6 6 6"/>');

/** The up or down chevron of a change, with its direction for a screen reader. */
export function directionHtml(delta: number): string {
  const word = t(delta > 0 ? "relation.rose" : "relation.fell");
  return `${delta > 0 ? UP_SVG : CHEVRON_SVG}<span class="yui-sr-only">${word}: </span>`;
}

/** `Nmin` under an hour, `Nh` under a day, else `Nd`. */
export function ageText(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000));
  if (mins < 60) return `${mins}min`;
  return mins < 1440 ? `${Math.round(mins / 60)}h` : `${Math.round(mins / 1440)}d`;
}

/** Restarts a one-shot animation class. */
export function restart(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}
