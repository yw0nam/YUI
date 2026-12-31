/** Opens Developer Tools. */

import { Button } from "../../../../ui/controls/button/button";
import { Row } from "../../../../ui/controls/row/row";
import { t } from "../../../../ui/i18n";

interface DevtoolsRowProps {
  onOpen(): void;
}

export function DevtoolsRow({ onOpen }: DevtoolsRowProps) {
  return (
    <div className="yui-group">
      <Row label={t("devtools.label")}>
        <Button size="sm" className="yui-devtools-open" onClick={onOpen}>
          {t("devtools.open")}
        </Button>
      </Row>
    </div>
  );
}
