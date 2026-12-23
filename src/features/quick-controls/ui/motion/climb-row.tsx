/** Window climbing: a switch row with its Experimental badge, since the feature is unfinished. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../logger";
import { t } from "../../../../ui/i18n";
import type { SwitchRowStore } from "../switches/store-switch-row";
import { SwitchRow } from "../switches/switch-row";

export interface ClimbRowProps {
  store: SwitchRowStore;
  log: Logger;
}

export function ClimbRow({ store, log }: ClimbRowProps) {
  const enabled = useSyncExternalStore(store.subscribe, () => store.get().enabled);
  return (
    <SwitchRow
      label={
        <>
          {t("climb.label")} <span className="yui-badge">{t("climb.badge")}</span>
        </>
      }
      ariaLabel={t("climb.label")}
      checked={enabled}
      className="yui-climb-switch"
      onCheckedChange={(next) => {
        store.setEnabled(next);
        log.info("climb_toggle", { enabled: next });
      }}
    />
  );
}
