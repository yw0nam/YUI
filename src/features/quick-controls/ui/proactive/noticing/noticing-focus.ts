/** Where a request that asks for noticing lands in its row. */

export const DECISION_KEY_ID = "yui-decision-key";
export const DECISION_KEY_TARGET = `#${DECISION_KEY_ID}`;
/** The next thing to do: the switch, or the key while there is no switch to turn. */
export const NOTICING_TARGET = `.yui-noticing-switch:not(:disabled), ${DECISION_KEY_TARGET}`;
export const NOTICING_PICTURE_TARGET = ".yui-noticing-picture-switch";
