/** The chevron of a `<details>`, inside its summary: it points right and turns down while the details are open. */

import { Glyph } from "../../glyph/glyph";
import { CHEVRON_PATHS, ICON_ATTRS } from "../../glyph/glyph-markup";
import "./chevron.css";

export function Chevron() {
  return <Glyph attrs={{ ...ICON_ATTRS, className: "yui-chevron" }} paths={CHEVRON_PATHS} />;
}
