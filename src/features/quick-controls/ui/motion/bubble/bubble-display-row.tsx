/** Bubble display: the row is when the bubble leaves; the segment picks how. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import {
  BUBBLE_DISPLAYS,
  type BubbleDisplay,
  type BubbleDisplaySettingsStore,
} from "../../../../../settings/appearance/bubble-display-settings";
import { Row } from "../../../../../ui/controls/row/row";
import { Segment } from "../../../../../ui/controls/segment/segment";
import { t } from "../../../../../ui/i18n";

export interface BubbleDisplayRowProps {
  store: BubbleDisplaySettingsStore;
  log: Logger;
}

export function BubbleDisplayRow({ store, log }: BubbleDisplayRowProps) {
  const mode = useSyncExternalStore(store.subscribe, () => store.current().mode);

  const handleChange = (picked: BubbleDisplay): void => {
    if (picked === mode) return;
    store.setMode(picked);
    log.info("bubble_display_change", { mode: picked });
  };

  return (
    <Row className="yui-bubble-display" label={t("bubble_display.when")}>
      <Segment
        options={BUBBLE_DISPLAYS.map((value) => ({
          value,
          label: t(`bubble_display.${value}`),
        }))}
        value={mode}
        label={t("bubble_display.when")}
        onValueChange={handleChange}
      />
    </Row>
  );
}
