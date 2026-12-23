/** How often she speaks up: the device-wide pace segment under its group heading. */

import { useSyncExternalStore } from "react";
import type {
  BasePace,
  BasePaceSettingsStore,
} from "../../../../../settings/active-hours/base-pace-settings";
import { Segment } from "../../../../../ui/controls/segment/segment";
import { t } from "../../../../../ui/i18n";
import { TabGroup } from "../../tabs/tab-group";

const PACES: readonly BasePace[] = ["low", "normal", "high"];

export interface PaceGroupProps {
  store: BasePaceSettingsStore;
}

export function PaceGroup({ store }: PaceGroupProps) {
  const pace = useSyncExternalStore(store.subscribe, () => store.get().pace);
  return (
    <TabGroup scope="all" title={t("base_pace.title")}>
      <Segment
        className="yui-base-pace-seg"
        options={PACES.map((value) => ({ value, label: t(`active_hours.pace_${value}`) }))}
        value={pace}
        label={t("base_pace.title")}
        onValueChange={store.setPace}
      />
    </TabGroup>
  );
}
