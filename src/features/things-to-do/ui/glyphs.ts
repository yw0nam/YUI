/** Line glyphs for the Things to do button and popover rows. */

export const THINGS_GLYPHS = {
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  focus: '<circle cx="12" cy="13" r="7"/><path d="M12 13V9.5M10 3.5h4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  bell: '<path d="M6.5 10a5.5 5.5 0 0 1 11 0c0 4.5 1.8 6 1.8 6H4.7s1.8-1.5 1.8-6Z"/><path d="M10 19a2 2 0 0 0 4 0"/>',
  back: '<path d="M14.5 6.5 9 12l5.5 5.5"/>',
} as const;

export type ThingsGlyph = keyof typeof THINGS_GLYPHS;
