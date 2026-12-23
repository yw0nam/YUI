/** Glyphs the settings pages render as JSX. */

import type { SettingsPage } from "../../../settings/panels/settings-pages";
import { Glyph } from "../../../ui/glyph/glyph";
import {
  BOLD_ICON_ATTRS,
  CHECK_PATHS,
  DOTS_PATHS,
  FILL_ICON_ATTRS,
  ICON_ATTRS,
  PLUS_PATHS,
  REMOVE_PATHS,
  RENAME_PATHS,
} from "../../../ui/glyph/glyph-markup";
import type { IconName } from "../../../ui/glyph/icon/icon-art";
import { COPY_PATHS, PHOTO_PATHS } from "./glyph-markup";

/** The check of a done line and of a Copied pill. */
export const DONE_GLYPH = <Glyph attrs={ICON_ATTRS} paths={CHECK_PATHS} />;

/** Rail icons — the sticker family's names, keyed by page. */
export const TAB_ICONS: Record<SettingsPage, IconName> = {
  conn: "conn",
  voice: "voice",
  persona: "persona",
  body: "char",
  hist: "history",
  together: "people",
  listening: "mic",
  perms: "shield",
  plugins: "plugin",
  react: "proactive",
  motion: "move",
  general: "general",
};

/** The rename and remove glyphs of a list row. */
export const RENAME_GLYPH = <Glyph attrs={ICON_ATTRS} paths={RENAME_PATHS} />;
export const REMOVE_GLYPH = <Glyph attrs={ICON_ATTRS} paths={REMOVE_PATHS} />;

/** The plus of an add button, 2px stroke. */
export const PLUS_GLYPH = <Glyph attrs={BOLD_ICON_ATTRS} paths={PLUS_PATHS} />;

/** The preset manage list's photo and copy-URL glyphs, and the header's manage dots. */
export const PHOTO_GLYPH = <Glyph attrs={ICON_ATTRS} paths={PHOTO_PATHS} />;
export const COPY_GLYPH = <Glyph attrs={BOLD_ICON_ATTRS} paths={COPY_PATHS} />;
export const DOTS_GLYPH = <Glyph attrs={FILL_ICON_ATTRS} paths={DOTS_PATHS} />;
