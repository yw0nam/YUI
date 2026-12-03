/** Shared attributes and markup for line glyphs. */
// concept-owner: line-glyph-paths

/** A line glyph's attributes, as React names them; they draw it at whatever stroke width the caller adds. */
export const LINE_ATTRS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": "true",
} as const;

/** A 24px line glyph's attributes at the standard 1.5 stroke. */
export const ICON_ATTRS = { ...LINE_ATTRS, strokeWidth: "1.5" } as const;

/** The 24px line glyph the Threads window styles. */
export const GLYPH_ATTRS = { className: "yui-threads-glyph", ...ICON_ATTRS } as const;

/** An attribute's markup name: `class`, `viewBox` as it is, the rest in kebab case. */
const markupName = (name: string): string =>
  name === "className"
    ? "class"
    : name === "viewBox"
      ? name
      : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** A 24px line glyph's markup around `paths`, drawn with `attrs` over the Threads-styled default. */
export const glyph = (
  paths: string,
  attrs: Readonly<Record<string, string>> = GLYPH_ATTRS,
): string =>
  `<svg ${Object.entries(attrs)
    .map(([name, value]) => `${markupName(name)}="${value}"`)
    .join(" ")}>${paths}</svg>`;

/** A check mark: a picked choice or a read Thread. */
export const CHECK_PATHS = '<path d="M5 12.5 9.5 17 19 7"/>';
export const CHECK_SVG = glyph(CHECK_PATHS);

/** A cross: dismiss, delete or close. */
export const CROSS_PATHS = '<path d="M6 6l12 12M18 6L6 18"/>';
/** The cross at the 2px stroke the delete and dismiss buttons use. */
export const CROSS_SVG = glyph(CROSS_PATHS, { ...LINE_ATTRS, strokeWidth: "2" });

/** The input's smaller cross: the attachment's remove and the error's dismiss glyph. */
export const SMALL_CROSS_PATHS = '<path d="M7 7l10 10M17 7L7 17"/>';

/** A chevron: a fold that opens to the right. */
export const CHEVRON_PATHS = '<path d="M9 6l6 6-6 6"/>';
/** The chevron as the History rows draw it: 14px under the 0.9rem line, so it carries the heavier stroke. */
export const HIST_CHEVRON_SVG = glyph(CHEVRON_PATHS, {
  ...LINE_ATTRS,
  strokeWidth: "2",
  width: "14",
  height: "14",
});

/** The key field's clear cross, at the 1.5 stroke of the entry panel's icons. */
export const CHATKEY_CLEAR_SVG = glyph(CROSS_PATHS, { ...LINE_ATTRS, strokeWidth: "1.5" });
