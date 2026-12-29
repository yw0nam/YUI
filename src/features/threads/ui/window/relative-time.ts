/** `<time>` elements reading `relativeTime` for the Threads window and its Terminal list. */

import { relativeTime } from "../../../../ui/i18n/relative-time";

/** A `<time>` reading `relativeTime(at, now)`, which `refreshTimes` redraws. */
export function timeEl(at: number, now: number): HTMLTimeElement {
  const el = document.createElement("time");
  el.dataset.at = String(at);
  el.textContent = relativeTime(at, now);
  return el;
}

/** Redraws every `timeEl` under `root` and nothing else. */
export function refreshTimes(root: ParentNode, now: number): void {
  for (const el of root.querySelectorAll<HTMLElement>("time[data-at]")) {
    el.textContent = relativeTime(Number(el.dataset.at), now);
  }
}
