/** A more fold: a chevron summary over its rows, closed by default. */

import type { ReactNode, Ref } from "react";
import { Glyph } from "../../glyph/glyph";
import { CHEVRON_PATHS, ICON_ATTRS } from "../../glyph/glyph-markup";

export interface DisclosureProps {
  /** The summary's text; the caller passes the translated label. */
  label: string;
  /** Classes beside `yui-more`. */
  className?: string;
  ref?: Ref<HTMLDetailsElement>;
  children: ReactNode;
}

export function Disclosure({ label, className, ref, children }: DisclosureProps) {
  return (
    <details ref={ref} className={className ? `yui-more ${className}` : "yui-more"}>
      <summary>
        <Glyph attrs={ICON_ATTRS} paths={CHEVRON_PATHS} />
        {label}
      </summary>
      {children}
    </details>
  );
}
