/** Playful reactions: the switch row with the excluded-apps count, opening the list in place. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import { ExcludedAppsList } from "../../excluded-apps/excluded-apps-list";
import type { SwitchRowStore } from "../../switches/store-switch-row";
import type { MotionPorts } from "../motion-ports";

export interface PlayfulRowProps {
  playfulReactions: SwitchRowStore;
  windowPushOtherApps: SwitchRowStore;
  windowMovePermission: MotionPorts["windowMovePermission"];
  excludedApps: MotionPorts["excludedApps"];
  listOpenApps: MotionPorts["listOpenApps"];
  windows: boolean;
  revision: number;
  log: Logger;
}

export function PlayfulRow({
  playfulReactions,
  excludedApps,
  listOpenApps,
  revision,
  log,
}: PlayfulRowProps) {
  const enabled = useSyncExternalStore(
    playfulReactions.subscribe,
    () => playfulReactions.get().enabled,
  );
  const apps = useSnapshot(excludedApps.get, excludedApps.subscribe);
  const value =
    apps.length === 0
      ? t("playful.excluded_none")
      : t("playful.excluded_count", { n: apps.length });

  return (
    <DisclosureRow
      className="yui-playful-row"
      label={t("playful.label")}
      value={value}
      switch={{
        checked: enabled,
        onCheckedChange: (next) => {
          playfulReactions.setEnabled(next);
          log.info("playful_reactions_toggle", { enabled: next });
        },
        className: "yui-playful-switch",
      }}
    >
      <ExcludedAppsList
        excludedApps={excludedApps}
        listOpenApps={listOpenApps}
        revision={revision}
      />
    </DisclosureRow>
  );
}
