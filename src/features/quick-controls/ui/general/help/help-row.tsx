/** Help: one row that opens on an Ask button per bundled guide, and the replay of the first conversation. */

import type { GuideKey } from "../../../../../contract";
import { GUIDES } from "../../../../../io/guide/guides";
import { Button } from "../../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";

interface HelpRowProps {
  onGuide(guide: GuideKey, text: string): void;
  /** The pet window replays the first conversation; absent keeps its row out. */
  onReplay?: () => void;
}

export function HelpRow({ onGuide, onReplay }: HelpRowProps) {
  return (
    <div className="yui-group">
      <DisclosureRow label={t("help.section")}>
        {GUIDES.map((guide) => (
          <Row key={guide} label={t(`help.${guide}.label`)}>
            <Button
              size="sm"
              data-guide={guide}
              onClick={() => onGuide(guide, t(`help.${guide}.request`))}
            >
              {t("help.ask")}
            </Button>
          </Row>
        ))}
        {onReplay ? (
          <Row label={t("help.replay.label")}>
            <Button
              size="sm"
              className="yui-help-replay"
              aria-label={t("help.replay.aria")}
              onClick={onReplay}
            >
              {t("help.replay.action")}
            </Button>
          </Row>
        ) : null}
      </DisclosureRow>
    </div>
  );
}
