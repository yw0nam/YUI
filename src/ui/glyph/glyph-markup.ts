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

/** A 24px line glyph's attributes at the heavier 2 stroke the small buttons use. */
export const BOLD_ICON_ATTRS = { ...LINE_ATTRS, strokeWidth: "2" } as const;

/** A 24px filled glyph's attributes (play triangle, pause bars). */
export const FILL_ICON_ATTRS = {
  viewBox: "0 0 24 24",
  fill: "currentColor",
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

/** A line glyph's markup around `paths`; `attrs` replace the Threads-styled default. */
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
export const CROSS_SVG = glyph(CROSS_PATHS, BOLD_ICON_ATTRS);

/** The input's smaller cross: the attachment's remove and the error's dismiss glyph. */
export const SMALL_CROSS_PATHS = '<path d="M7 7l10 10M17 7L7 17"/>';

/** A chevron: a fold that opens to the right. */
export const CHEVRON_PATHS = '<path d="M9 6l6 6-6 6"/>';
/** A downward chevron: the speech bubble's more-pages mark. */
export const CHEVRON_DOWN_PATHS = '<path d="m6 9 6 6 6-6"/>';
/** The 14px heavier-stroke attributes for the session, delegation and motion row chevrons. */
export const SMALL_CHEVRON_ATTRS = {
  ...BOLD_ICON_ATTRS,
  width: "14",
  height: "14",
} as const;
/** The chevron the session, delegation and motion rows draw: 14px and the heavier stroke, CSS rotating it when the row opens. */
export const SMALL_CHEVRON_SVG = glyph(CHEVRON_PATHS, SMALL_CHEVRON_ATTRS);

/** An exclamation-in-circle warning mark: shared by inline error rows and the status label's failure cue. */
export const WARN_PATHS = '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5M12 16.2v.1"/>';

/** An unlocked padlock: the status label's standing Allow all commands cue. */
export const PADLOCK_PATHS =
  '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.7"/>';

/** A filled right triangle: audition or preview playback. */
export const PLAY_PATHS = '<path d="M8 5v14l11-7z"/>';

/** A pencil: inline rename on an asset or motion row. */
export const RENAME_PATHS =
  '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>';

/** A trash bin: two-step remove on an asset or motion row. */
export const REMOVE_PATHS =
  '<path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>';

/** A plus sign: add-from-file or new-item buttons. */
export const PLUS_PATHS = '<path d="M12 5v14M5 12h14"/>';
