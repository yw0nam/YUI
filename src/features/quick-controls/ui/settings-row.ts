/** What counts as one settings row: shared by the Advanced fold's count and settings search. */

/** One settings row element; a row inside another one is not counted separately. */
export const SETTINGS_ROW = ".yui-row, .yui-stack, .yui-gain";

/** A row that opens in place, holding its own rows. */
export const SETTINGS_FOLD_ROW = ".yui-disclosure-row, .yui-caution-row";

/** Every row a tab can show, a fold row and the rows it holds alike. */
export const SETTINGS_ROWS = `${SETTINGS_ROW}, ${SETTINGS_FOLD_ROW}`;
