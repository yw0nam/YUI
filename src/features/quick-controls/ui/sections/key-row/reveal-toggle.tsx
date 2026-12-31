/** The eye button that shows or masks a key field; `idPrefix` names its i18n keys. */

import { Button } from "../../../../../ui/controls/button/button";
import { Tip } from "../../../../../ui/controls/tooltip";
import { Glyph } from "../../../../../ui/glyph/glyph";
import { t } from "../../../../../ui/i18n";
import { CHATKEY_EYE_GLYPH, CHATKEY_EYE_OFF_GLYPH } from "../../constants";
import "./key-row.css";

export function RevealToggle({
  idPrefix,
  revealed,
  onToggle,
}: {
  idPrefix: string;
  revealed: boolean;
  onToggle(): void;
}) {
  const label = t(revealed ? `${idPrefix}.hide` : `${idPrefix}.show`);
  return (
    <Tip text={label}>
      <Button
        variant="quiet"
        iconOnly
        className="yui-chatkey__toggle"
        aria-pressed={revealed}
        aria-label={label}
        onClick={onToggle}
      >
        <Glyph {...(revealed ? CHATKEY_EYE_OFF_GLYPH : CHATKEY_EYE_GLYPH)} />
      </Button>
    </Tip>
  );
}
