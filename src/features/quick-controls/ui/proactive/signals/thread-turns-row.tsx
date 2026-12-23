/** Thread turns: a row that opens the three levels in place, held disabled with its reason while signals are off. */

import { useSyncExternalStore } from "react";
import {
  THREAD_TURNS,
  type ThreadTurnsSettingsStore,
} from "../../../../../settings/threads/thread-turns-settings";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { Row } from "../../../../../ui/controls/row/row";
import { Segment } from "../../../../../ui/controls/segment/segment";
import { t } from "../../../../../ui/i18n";

export interface ThreadTurnsRowProps {
  store: ThreadTurnsSettingsStore;
  /** External signals are off: the levels are held with their reason. */
  disabled: boolean;
}

export function ThreadTurnsRow({ store, disabled }: ThreadTurnsRowProps) {
  const level = useSyncExternalStore(store.subscribe, () => store.get().level);
  return (
    <DisclosureRow label={t("threadTurns.label")} value={t(`threadTurns.${level}`)}>
      <Row
        label={t("threadTurns.label")}
        sub={disabled ? t("threadTurns.disabled_reason") : undefined}
      >
        <Segment
          className="yui-threadturns-seg"
          options={THREAD_TURNS.map((turn) => ({
            value: turn,
            label: t(`threadTurns.${turn}`),
          }))}
          value={level}
          label={t("threadTurns.label")}
          disabled={disabled}
          onValueChange={store.setLevel}
        />
      </Row>
    </DisclosureRow>
  );
}
