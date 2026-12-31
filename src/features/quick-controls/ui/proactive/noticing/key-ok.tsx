/** The company accepted the key: the line a passed check leaves. */

import { t } from "../../../../../ui/i18n";
import { DONE_GLYPH } from "../../glyphs";

export function KeyOk() {
  return (
    <p className="yui-noticing__ok yui-check__fade" role="status">
      {DONE_GLYPH}
      <span>{t("noticing.key_ok")}</span>
    </p>
  );
}
