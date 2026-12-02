/** The shown bubble, which steps aside while an Ask card shows. */
export const BUBBLE =
  ".yui-ui:not(:has(.yui-ask-card:not([hidden]), .yui-cmd-reply:not([hidden]), .yui-cmd-list:not([hidden]))) .yui-bubble.is-visible";

/** The UI layer's attribute while the Character menu shows over her; the stylesheet fades the chip column on it. */
export const MENU_OPEN_ATTR = "data-menu-open";

/** The chip column, which takes no hits while the Character menu is open. */
const CHIP_COLUMN = `.yui-ui:not([${MENU_OPEN_ATTR}]) .yui-chip-column`;

/**
 * Overlay elements that must take OS pointer events while shown — everything else in the overlay
 * stays click-through. Of the bubble, the box (a click completes the line), the buttons on its edge,
 * the speech action button under the text, and the backlog's toggle and open panel are targets; the
 * area around them passes through to the character. The status label takes them on its capture
 * button and on its action button while it offers one, and on neither while a relation shift's
 * staging plays. The chips and the column's "+N" button take
 * them while they show and the Character menu is closed, and the Ask card while it shows.
 */
export const INTERACTIVE_OVERLAY_SELECTORS = [
  ".yui-input.is-open",
  ".yui-cmd-list:not([hidden])",
  ".yui-ui:not(:has(.yui-ask-card:not([hidden]))) .yui-cmd-reply:not([hidden])",
  `${BUBBLE} .yui-bubble__tools button`,
  `${BUBBLE} .yui-bubble__box`,
  `${BUBBLE} .yui-bubble__speech-action button`,
  `${BUBBLE} .yui-bubble__backlog-toggle:not([hidden])`,
  `${BUBBLE} .yui-bubble__backlog:not([hidden])`,
  ".yui-root:not([data-relation-shift]) .yui-status.is-visible .yui-status__capture:not([hidden])",
  ".yui-root:not([data-relation-shift]) .yui-status.is-visible .yui-status__action:not([hidden])",
  `${CHIP_COLUMN} .yui-deleg.is-visible .yui-deleg__chip`,
  `${CHIP_COLUMN} .yui-deleg.is-visible .yui-deleg__list.is-open`,
  `${CHIP_COLUMN} .yui-sigchips.is-visible .yui-sigchip`,
  `${CHIP_COLUMN} .yui-sigchips.is-visible .yui-sigchip__more`,
  `${CHIP_COLUMN} .yui-sigdetails`,
  `${CHIP_COLUMN} .yui-threadchip:not([hidden])`,
  `${CHIP_COLUMN} .yui-chip-column__fold:not([hidden])`,
  ".yui-ask-card:not([hidden])",
] as const;
