/** The pop-out glyph's svg attributes, as React names them. */
export const POP_ICON_ATTRS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": "true",
} as const;

/** The pop-out glyph's inner markup: arrows out to the message window. */
export const POP_ICON_PATHS = '<path d="M14 4h6v6M20 4l-8 8M10 20H4v-6M4 20l8-8"/>';
