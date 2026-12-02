/** A line glyph as JSX, with the same attributes as the vanilla SVG markup. */

import clsx from "clsx";
import { GLYPH_ATTRS } from "./glyph-markup";

interface GlyphProps {
  paths: string;
  className?: string;
}

export function Glyph({ paths, className }: GlyphProps) {
  return (
    <svg
      {...GLYPH_ATTRS}
      className={clsx(GLYPH_ATTRS.className, className)}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: the paths are static SVG path markup.
      dangerouslySetInnerHTML={{ __html: paths }}
    />
  );
}
