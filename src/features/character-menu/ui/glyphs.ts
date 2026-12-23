/** The Character menu's glyphs by item glyph id: sticker icons for things and plain line glyphs for operations. */

import {
  BOLD_ICON_ATTRS,
  CHECK_PATHS,
  FILL_ICON_ATTRS,
  GLYPH_ATTRS,
  ICON_ATTRS,
  PLAY_PATHS,
} from "../../../ui/glyph/glyph-markup";
import type { IconName } from "../../../ui/glyph/icon/icon-art";

/** A plain line glyph: its attributes as React names them, and its inner markup. */
export interface PlainGlyph {
  attrs: Readonly<Record<string, string>>;
  paths: string;
}

/** One drawing: a sticker icon or a plain line glyph. */
export type MenuGlyph = { icon: IconName } | PlainGlyph;

export const GLYPHS: Partial<Record<string, MenuGlyph>> = {
  talk: { icon: "talk" },
  rest: { icon: "rest" },
  focus: { icon: "focus" },
  step_aside: { icon: "aside" },
  click_through: { icon: "thru" },
  listen: { icon: "mic" },
  settings: { icon: "gear" },
  body: { icon: "look" },
  voice: { icon: "voice" },
  mute: { icon: "voice-off" },
  pace0: { icon: "pace0" },
  pace1: { icon: "pace1" },
  pace2: { icon: "pace2" },
  threads: { icon: "threads" },
  unified: { icon: "uni" },
  terminal: { icon: "term" },
  reset: { icon: "reset" },
  off: { icon: "off" },
  quit: { icon: "quit" },
  start: { attrs: FILL_ICON_ATTRS, paths: PLAY_PATHS },
  end: {
    attrs: FILL_ICON_ATTRS,
    paths: '<rect x="6" y="6" width="12" height="12" rx="2.5"/>',
  },
  more: {
    attrs: FILL_ICON_ATTRS,
    paths: '<circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/>',
  },
  back: { attrs: ICON_ATTRS, paths: '<path d="M14.5 6.5 9 12l5.5 5.5"/>' },
  out: {
    attrs: ICON_ATTRS,
    paths:
      '<path d="M13.5 5H19v5.5"/><path d="m19 5-8 8"/><path d="M17 13.5V19H5V7h5.5"/>',
  },
};

/** The trailing chevron on a pill that opens a list. */
export const CHEVRON: PlainGlyph = {
  attrs: { className: "yui-cmenu__chev", ...BOLD_ICON_ATTRS },
  paths: '<path d="M9.5 6.5 15 12l-5.5 5.5"/>',
};

/** The check on the picked choice. */
export const CHECK: PlainGlyph = { attrs: GLYPH_ATTRS, paths: CHECK_PATHS };
