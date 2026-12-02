/** A Threads line glyph as JSX, with the attributes `threads/glyphs.ts` draws its markup with. */

import { GLYPH_ATTRS } from "../glyphs";

/** `className` joins the glyph's own class. */
export function Glyph({ paths, className }: { paths: string; className?: string }) {
  return (
    <svg
      {...GLYPH_ATTRS}
      className={className ? `${GLYPH_ATTRS.className} ${className}` : GLYPH_ATTRS.className}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: the paths are constants of this folder.
      dangerouslySetInnerHTML={{ __html: paths }}
    />
  );
}
