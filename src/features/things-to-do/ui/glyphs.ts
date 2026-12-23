/** The Things to do rows' sticker icons and the Back row's plain chevron. */

import type { IconName } from "../../../ui/glyph/icon/icon-art";

export const THINGS_GLYPHS = {
  focus: "focus",
  sun: "sun",
  bell: "bell",
} as const satisfies Record<string, IconName>;

export type ThingsGlyph = keyof typeof THINGS_GLYPHS;

export const BACK_PATHS = '<path d="M14.5 6.5 9 12l5.5 5.5"/>';
