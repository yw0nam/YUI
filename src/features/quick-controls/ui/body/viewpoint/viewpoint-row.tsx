/** The view reset: a button that turns the camera back to its default view. */

import type { Logger } from "../../../../../logger";
import { Button } from "../../../../../ui/controls/button/button";
import { Row } from "../../../../../ui/controls/row/row";
import { Tip } from "../../../../../ui/controls/tooltip";
import { t } from "../../../../../ui/i18n";

interface ViewpointRowProps {
  onReset(): void;
  log: Logger;
}

export function ViewpointRow({ onReset, log }: ViewpointRowProps) {
  return (
    <Row label={t("viewpoint.section")}>
      <Tip text={t("viewpoint.sub")}>
        <Button
          size="sm"
          className="yui-viewpoint-reset"
          onClick={() => {
            onReset();
            log.info("viewpoint_reset");
          }}
        >
          {t("viewpoint.reset")}
        </Button>
      </Tip>
    </Row>
  );
}
