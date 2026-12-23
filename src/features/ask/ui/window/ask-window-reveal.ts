/** Keeps what the keyboard is on above the answers, which stay over the bottom of the scroll box. */

import type { SyntheticEvent } from "react";

/** The fade over the answers' top edge while more sits below (../card/ask-card.css). */
const FADE_PX = 32;

export function revealAboveActions(event: SyntheticEvent<HTMLElement>): void {
  const target = event.target as HTMLElement;
  // A press must not move the row under the pointer, so only the keyboard's focus scrolls.
  if (!target.matches(":focus-visible")) return;
  const actions = target
    .closest(".yui-ask-window__page")
    ?.querySelector<HTMLElement>(".yui-ask-card__actions");
  if (!actions || actions.contains(target)) return;
  event.currentTarget.style.scrollPaddingBottom = `${actions.offsetHeight + FADE_PX}px`;
  // With the field's label or hint, where it has one.
  const shown = target.closest("label, .yui-settings-card__note") ?? target;
  shown.scrollIntoView?.({ block: "nearest" });
}
