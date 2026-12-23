/** A folded warning: a title that alone tells the fact, and the details on a click. */

import { clsx } from "clsx";
import { Icon } from "../../glyph/icon/icon";
import type { DisclosureProps } from "../disclosure";
import { Chevron } from "../disclosure/chevron";
import "./caution-row.css";

/** `label` states the fact itself, since it is all a closed row shows. */
export function CautionRow({ label, className, ref, children }: DisclosureProps) {
  return (
    <details ref={ref} className={clsx("yui-caution-row", className)}>
      <summary className="yui-caution-row__head">
        <Icon name="warn" size={26} />
        <span className="yui-caution-row__title">{label}</span>
        <Chevron />
      </summary>
      <div className="yui-caution-row__body">{children}</div>
    </details>
  );
}
