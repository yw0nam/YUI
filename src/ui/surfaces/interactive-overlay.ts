/** The shown bubble, which steps aside while a Command reply or the command list shows. */
export const BUBBLE = ".yui-bubble.is-visible:not([data-cmd-aside])";

/** The receded bubble's pill-only state, which also steps aside for the command list or a Command reply. */
export const BUBBLE_RECEDED = ".yui-bubble.is-receded:not([data-cmd-aside])";

/** The UI layer's attribute while the Character menu shows over her; the stylesheet fades the chip column on it. */
export const MENU_OPEN_ATTR = "data-menu-open";

/** The chip column, which takes no hits while the Character menu is open. */
const CHIP_COLUMN = `.yui-ui:not([${MENU_OPEN_ATTR}]) .yui-chip-column`;

/** The Ask chip, which takes no hits while the Character menu is open. */
const ASK_CHIP = `.yui-ui:not([${MENU_OPEN_ATTR}]) .yui-askchip.is-in`;

/**
 * Overlay elements that must take OS pointer events while shown — everything else in the overlay
 * stays click-through. Of the bubble, the box (a click completes the line), the buttons on its edge,
 * the speech action button under the text, and the backlog's toggle and open panel are targets; the
 * area around them passes through to the character. The status label takes them on its screen-watch
 * button, its capture button and its action button while it offers one, and on none while a relation
 * shift's staging plays. The chips, the column's "+N" button and the Ask chip take
 * them while they show and the Character menu is closed.
 */
export const INTERACTIVE_OVERLAY_SELECTORS = [
  ".yui-input.is-open",
  ".yui-cmd-list:not([hidden])",
  ".yui-cmd-reply:not([hidden])",
  `${BUBBLE} .yui-bubble__tools button`,
  `${BUBBLE} .yui-bubble__box`,
  `${BUBBLE} .yui-bubble__speech-action button`,
  `${BUBBLE} .yui-bubble__backlog-toggle:not([hidden])`,
  `${BUBBLE} .yui-bubble__backlog:not([hidden])`,
  `${BUBBLE_RECEDED} .yui-bubble__backlog-toggle:not([hidden])`,
  `${BUBBLE_RECEDED} .yui-bubble__backlog:not([hidden])`,
  ".yui-root:not([data-relation-shift]) .yui-status.is-visible .yui-status__screen:not([hidden])",
  ".yui-root:not([data-relation-shift]) .yui-status.is-visible .yui-status__capture:not([hidden])",
  ".yui-root:not([data-relation-shift]) .yui-status.is-visible .yui-status__allow-all-btn:not([hidden])",
  ".yui-root:not([data-relation-shift]) .yui-status.is-visible .yui-status__allow-all-detail:not([hidden])",
  ".yui-root:not([data-relation-shift]) .yui-status.is-visible .yui-status__action:not([hidden])",
  `${CHIP_COLUMN} .yui-deleg.is-visible .yui-deleg__chip`,
  `${CHIP_COLUMN} .yui-deleg.is-visible .yui-deleg__list.is-open`,
  `${CHIP_COLUMN} .yui-sigchips.is-visible .yui-sigchip`,
  `${CHIP_COLUMN} .yui-sigchips.is-visible .yui-sigchip__more`,
  `${CHIP_COLUMN} .yui-sigdetails`,
  `${CHIP_COLUMN} .yui-threadchip:not([hidden])`,
  `${CHIP_COLUMN} .yui-chip-column__fold:not([hidden])`,
  ASK_CHIP,
] as const;
