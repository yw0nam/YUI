/** A line glyph as JSX: one `<svg>` with the given attributes around constant inner markup. */

interface GlyphProps {
  /** The svg's attributes, as React names them. */
  attrs: Readonly<Record<string, string | boolean>>;
  paths: string;
}

// concept-owner: glyph-markup
export function Glyph({ attrs, paths }: GlyphProps) {
  return (
    <svg
      {...attrs}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: the paths are constants of the calling feature.
      dangerouslySetInnerHTML={{ __html: paths }}
    />
  );
}
