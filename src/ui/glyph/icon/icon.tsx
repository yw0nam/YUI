/** A sticker icon as JSX. It is decoration: the text or `aria-label` beside it names it. */

import { Glyph } from "../glyph";
import type { IconName } from "./icon-art";
import { iconLayers } from "./icon-markup";

interface IconProps {
  name: IconName;
  /** Whole px, 18 or more. */
  size?: number;
}

export function Icon({ name, size = 20 }: IconProps) {
  const px = String(size);
  return (
    <Glyph
      attrs={{
        className: "yui-icon",
        "data-icon": name,
        viewBox: "0 0 32 32",
        width: px,
        height: px,
        "aria-hidden": "true",
      }}
      paths={iconLayers(name)}
    />
  );
}
