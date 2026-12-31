/** The Character menu's glyphs by item glyph id: sticker icons for things and plain line glyphs for operations. */

import {
  BOLD_ICON_ATTRS,
  CHECK_PATHS,
  CHEVRON_LEFT_PATHS,
  CHEVRON_PATHS,
  DOTS_PATHS,
  FILL_ICON_ATTRS,
  ICON_ATTRS,
} from "../../../ui/glyph/glyph-markup";
import { ICON_ART, type IconName } from "../../../ui/glyph/icon/icon-art";

/** A plain line glyph: its attributes as React names them, and its inner markup. */
export interface PlainGlyph {
  attrs: Readonly<Record<string, string>>;
  paths: string;
}

/** One drawing: a sticker icon or a plain line glyph. */
export type MenuGlyph = { icon: IconName } | PlainGlyph;

export const GLYPHS: Partial<Record<string, MenuGlyph>> = {
  talk: { icon: "talk" },
  things: { icon: "together" },
  rest: { icon: "rest" },
  focus: { icon: "focus" },
  break: { icon: "break" },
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
  letter: { icon: "letter" },
  unified: { icon: "uni" },
  terminal: { icon: "term" },
  reset: { icon: "reset" },
  off: { icon: "off" },
  quit: { icon: "quit" },
  end: {
    attrs: FILL_ICON_ATTRS,
    paths: '<rect x="6" y="6" width="12" height="12" rx="2.5"/>',
  },
  more: { attrs: FILL_ICON_ATTRS, paths: DOTS_PATHS },
  back: { attrs: ICON_ATTRS, paths: CHEVRON_LEFT_PATHS },
  out: {
    attrs: ICON_ATTRS,
    paths: '<path d="M13.5 5H19v5.5"/><path d="m19 5-8 8"/><path d="M17 13.5V19H5V7h5.5"/>',
  },
};

/** The sticker icon a menu of rows names; none for a name outside the family. */
export const iconOf = (name: string): IconName | undefined =>
  Object.hasOwn(ICON_ART, name) ? (name as IconName) : undefined;

/** The trailing chevron on a pill that opens a list. */
export const CHEVRON: PlainGlyph = {
  attrs: { className: "yui-cmenu__chev", ...BOLD_ICON_ATTRS },
  paths: CHEVRON_PATHS,
};

/** The check on the picked choice. */
export const CHECK: PlainGlyph = { attrs: BOLD_ICON_ATTRS, paths: CHECK_PATHS };
