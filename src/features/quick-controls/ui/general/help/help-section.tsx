/** The Help section: one Ask button per bundled guide, then the caller's extra rows. */

import type { ReactNode } from "react";
import type { GuideKey } from "../../../../../contract";
import { GUIDES } from "../../../../../io/guide/guides";
import { Button } from "../../../../../ui/controls/button/button";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";
import { SectionHead } from "../../sections/section-head/section-head";

export function HelpSection({
  onGuide,
  children,
}: {
  onGuide: (guide: GuideKey, text: string) => void;
  children?: ReactNode;
}) {
  return (
    <div className="yui-sec">
      <SectionHead title={t("help.section")} />
      <div className="yui-group">
        {GUIDES.map((guide) => (
          <Row key={guide} label={t(`help.${guide}.label`)} sub={t(`help.${guide}.sub`)}>
            <Button
              variant="soft"
              size="sm"
              data-guide={guide}
              onClick={() => onGuide(guide, t(`help.${guide}.request`))}
            >
              {t("help.ask")}
            </Button>
          </Row>
        ))}
        {children}
      </div>
    </div>
  );
}
