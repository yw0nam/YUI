/** Shared attributes and markup for line glyphs. */

/** A 24px line glyph's attributes, as React names them; they draw it without a stylesheet. */
export const ICON_ATTRS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: "1.5",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": "true",
} as const;

/** The 24px line glyph the Threads window styles. */
export const GLYPH_ATTRS = { className: "yui-threads-glyph", ...ICON_ATTRS } as const;

/** An attribute's markup name: `class`, `viewBox` as it is, the rest in kebab case. */
const markupName = (name: string): string =>
  name === "className"
    ? "class"
    : name === "viewBox"
      ? name
      : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** A 24px line glyph's markup around `paths`. */
export const glyph = (paths: string): string =>
  `<svg ${Object.entries(GLYPH_ATTRS)
    .map(([name, value]) => `${markupName(name)}="${value}"`)
    .join(" ")}>${paths}</svg>`;

/** A check mark: a picked choice or a read Thread. */
export const CHECK_PATHS = '<path d="M5 12.5 9.5 17 19 7"/>';
export const CHECK_SVG = glyph(CHECK_PATHS);
