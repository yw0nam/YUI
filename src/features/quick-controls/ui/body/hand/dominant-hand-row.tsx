/** The Body page's Dominant hand row: the hand she works tool panels with. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import type { Hand } from "../../../../../renderer";
import {
  type DominantHandSettingsStore,
  HANDS,
} from "../../../../../settings/avatar/dominant-hand-settings";
import { Row } from "../../../../../ui/controls/row/row";
import { Segment } from "../../../../../ui/controls/segment";
import { t } from "../../../../../ui/i18n";

const LABEL_KEYS: Record<Hand, string> = { right: "hand.right", left: "hand.left" };

export function DominantHandRow({
  dominantHand,
  log,
}: {
  dominantHand: DominantHandSettingsStore;
  log: Logger;
}) {
  const hand = useSyncExternalStore(dominantHand.subscribe, () => dominantHand.current().hand);
  return (
    <div className="yui-sec">
      <div className="yui-group">
        <Row label={t("hand.label")} sub={t("hand.sub")}>
          <Segment<Hand>
            label={t("hand.label")}
            options={HANDS.map((value) => ({ value, label: t(LABEL_KEYS[value]) }))}
            value={hand}
            onValueChange={(next) => {
              dominantHand.setHand(next);
              log.info("dominant_hand_change", { hand: next });
            }}
          />
        </Row>
      </div>
    </div>
  );
}
