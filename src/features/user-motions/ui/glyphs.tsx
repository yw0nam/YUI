/** Line and filled glyphs used inside the Body › Motions section. */

import { Glyph } from "../../../ui/glyph/glyph";
import {
  BOLD_ICON_ATTRS,
  CROSS_PATHS,
  ICON_ATTRS,
  WARN_PATHS,
} from "../../../ui/glyph/glyph-markup";

export const PLAY_GLYPH = (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M8 5v14l11-7z" />
  </svg>
);

export const RENAME_GLYPH = (
  <svg {...ICON_ATTRS} aria-hidden="true">
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);

export const REMOVE_GLYPH = (
  <svg {...ICON_ATTRS} aria-hidden="true">
    <path d="M3 6h18" />
    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    <path d="M10 11v6M14 11v6" />
  </svg>
);

export const PLUS_GLYPH = (
  <svg {...BOLD_ICON_ATTRS} aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const WARN_GLYPH = <Glyph attrs={BOLD_ICON_ATTRS} paths={WARN_PATHS} />;

export const DISMISS_GLYPH = <Glyph attrs={BOLD_ICON_ATTRS} paths={CROSS_PATHS} />;
