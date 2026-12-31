/** The Dominant hand row: the hand she works tool panels with. */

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

interface DominantHandRowProps {
  dominantHand: DominantHandSettingsStore;
  log: Logger;
}

export function DominantHandRow({ dominantHand, log }: DominantHandRowProps) {
  const hand = useSyncExternalStore(dominantHand.subscribe, () => dominantHand.current().hand);
  return (
    <Row label={t("hand.label")}>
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
  );
}
