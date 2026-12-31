/** The shown bubble, which steps aside while a Command reply, the command list or the Things to do popover shows. */
export const BUBBLE = ".yui-bubble.is-visible:not([data-cmd-aside])";

/** The receded bubble's pill-only state, which also steps aside for the command list, a Command reply or the Things to do popover. */
export const BUBBLE_RECEDED = ".yui-bubble.is-receded:not([data-cmd-aside])";

/** The UI layer's attribute while the Character menu shows over her; the stylesheet fades the chip column on it. */
export const MENU_OPEN_ATTR = "data-menu-open";

/** The chip column, which takes no hits while the Character menu is open. */
const CHIP_COLUMN = `.yui-ui:not([${MENU_OPEN_ATTR}]) .yui-chip-column`;

/** The Ask chip, which takes no hits while the Character menu is open. */
const ASK_CHIP = `.yui-ui:not([${MENU_OPEN_ATTR}]) .yui-askchip.is-in`;

/** The Artifact chip beside it, under the same rule. */
const ARTIFACT_CHIP = `.yui-ui:not([${MENU_OPEN_ATTR}]) .yui-artifact-chip`;

/** The Letter mark beside her, which takes no hits while the Character menu or Things to do is open. */
const LETTER_MARK = `.yui-ui:not([${MENU_OPEN_ATTR}]):not(:has(.yui-things-pop.is-open)) .yui-letter-mark.is-on`;

/**
 * Overlay elements that must take OS pointer events while shown — everything else in the overlay
 * stays click-through. Of the bubble, the box (a click completes the line), the buttons on its edge,
 * the speech action button under the text, and the backlog's toggle and open panel are targets; the
 * area around them passes through to the character. The status label takes them on every icon
 * button, its revealed detail and its action button, and on none while a relation
 * shift's staging plays. The chips, the column's "+N" button, the Ask chip, the Artifact chip
 * and the Letter mark take them while they show and the Character menu is closed.
 */
export const INTERACTIVE_OVERLAY_SELECTORS = [
  ".yui-input.is-open",
  ".yui-cmd-list:not([hidden])",
  ".yui-things-pop.is-open",
  ".yui-cmd-reply:not([hidden])",
  `${BUBBLE} .yui-bubble__tools button`,
  `${BUBBLE} .yui-bubble__box`,
  `${BUBBLE} .yui-bubble__speech-action button`,
  `${BUBBLE} .yui-bubble__backlog-toggle:not([hidden])`,
  `${BUBBLE} .yui-bubble__backlog:not([hidden])`,
  `${BUBBLE_RECEDED} .yui-bubble__backlog-toggle:not([hidden])`,
  `${BUBBLE_RECEDED} .yui-bubble__backlog:not([hidden])`,
  ".yui-root:not([data-relation-shift]) .yui-status.is-visible .yui-status__btn:not([hidden])",
  ".yui-root:not([data-relation-shift]) .yui-status.is-visible .yui-status__detail:not([hidden])",
  ".yui-root:not([data-relation-shift]) .yui-status.is-visible .yui-status__action:not([hidden])",
  `${CHIP_COLUMN} .yui-deleg.is-visible .yui-deleg__chip`,
  `${CHIP_COLUMN} .yui-deleg.is-visible .yui-deleg__list.is-open`,
  `${CHIP_COLUMN} .yui-sigchips.is-visible .yui-sigchip`,
  `${CHIP_COLUMN} .yui-sigchips.is-visible .yui-sigchip__more`,
  `${CHIP_COLUMN} .yui-sigdetails`,
  `${CHIP_COLUMN} .yui-threadchip:not([hidden])`,
  `${CHIP_COLUMN} .yui-chip-column__fold:not([hidden])`,
  ASK_CHIP,
  ARTIFACT_CHIP,
  LETTER_MARK,
] as const;
