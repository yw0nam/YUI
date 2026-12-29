/** Playful reactions: the switch row with the excluded-apps count, opening the list in place. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import { Button } from "../../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { Toggletip } from "../../../../../ui/controls/toggletip/toggletip";
import { TroubleLine } from "../../../../../ui/controls/trouble-line/trouble-line";
import { t } from "../../../../../ui/i18n";
import { useSnapshot } from "../../../../../ui/use-snapshot/use-snapshot";
import { ExcludedAppsList } from "../../excluded-apps/excluded-apps-list";
import type { SwitchRowStore } from "../../switches/store-switch-row";
import { SwitchRow } from "../../switches/switch-row";
import type { MotionPorts } from "../motion-ports";
import { useWindowMovePermission } from "./use-window-move-permission";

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
  windowPushOtherApps,
  windowMovePermission,
  excludedApps,
  listOpenApps,
  windows,
  revision,
  log,
}: PlayfulRowProps) {
  const enabled = useSyncExternalStore(
    playfulReactions.subscribe,
    () => playfulReactions.get().enabled,
  );
  const pushOn = useSyncExternalStore(
    windowPushOtherApps.subscribe,
    () => windowPushOtherApps.get().enabled,
  );
  const { state: permission, read: readPermission } = useWindowMovePermission(windowMovePermission);
  const apps = useSnapshot(excludedApps.get, excludedApps.subscribe);
  const lacks = pushOn && permission === "denied";
  const value = lacks
    ? t("noticing.sign_trouble")
    : apps.length === 0
      ? t("playful.excluded_none")
      : t("playful.excluded_count", { n: apps.length });
  const pushLabel = t("window_push.label");
  const pushHelp = windows
    ? `${t("window_push.help")} ${t("window_push.help_win")}`
    : t("window_push.help");
  const troubleText = t("window_push.trouble");

  const onPushChange = (next: boolean): void => {
    windowPushOtherApps.setEnabled(next);
    log.info("window_push_other_apps_toggle", { enabled: next });
    if (!next) return;
    void readPermission().then((state) => {
      if (state === "denied" && windowPushOtherApps.get().enabled) {
        void windowMovePermission.request();
      }
    });
  };

  return (
    <DisclosureRow
      className="yui-playful-row"
      label={t("playful.label")}
      value={value}
      tone={lacks ? "danger" : undefined}
      switch={{
        checked: enabled,
        onCheckedChange: (next) => {
          playfulReactions.setEnabled(next);
          log.info("playful_reactions_toggle", { enabled: next });
        },
        className: "yui-playful-switch",
      }}
    >
      <SwitchRow
        label={
          <>
            {pushLabel}{" "}
            <Toggletip label={t("settings.about", { title: pushLabel })}>{pushHelp}</Toggletip>
          </>
        }
        ariaLabel={pushLabel}
        checked={pushOn}
        className="yui-window-push-switch"
        onCheckedChange={onPushChange}
      />
      {lacks ? (
        <TroubleLine
          danger
          text={troubleText}
          fix={
            <Button variant="link" onClick={windowMovePermission.openSettings}>
              {t("window_push.fix")}
            </Button>
          }
          rest={t("window_push.rest")}
          restLabel={t("settings.about", { title: troubleText })}
        />
      ) : null}
      <ExcludedAppsList
        excludedApps={excludedApps}
        listOpenApps={listOpenApps}
        revision={revision}
      />
    </DisclosureRow>
  );
}
