/** The Things to do rows' sticker icons. */

import type { IconName } from "../../../ui/glyph/icon/icon-art";

export const THINGS_GLYPHS = {
  focus: "focus",
  sun: "sun",
  bell: "bell",
} as const satisfies Record<string, IconName>;

export type ThingsGlyph = keyof typeof THINGS_GLYPHS;
