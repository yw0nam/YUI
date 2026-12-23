/** The Body page's view reset: the section whose head carries the button that returns the camera to its default view. */

import type { Logger } from "../../../../../logger";
import { Button } from "../../../../../ui/controls/button/button";
import { t } from "../../../../../ui/i18n";
import { SectionHead } from "../../sections/section-head/section-head";

export function ViewpointRow({ onReset, log }: { onReset(): void; log: Logger }) {
  return (
    <div className="yui-sec">
      <SectionHead title={t("viewpoint.section")} note={t("viewpoint.sub")}>
        <Button
          variant="link"
          className="yui-viewpoint-reset"
          onClick={() => {
            onReset();
            log.info("viewpoint_reset");
          }}
        >
          {t("viewpoint.reset")}
        </Button>
      </SectionHead>
    </div>
  );
}
