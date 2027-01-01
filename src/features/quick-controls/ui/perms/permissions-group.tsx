/** What the user allows: the two screen switches, the screen they send, excluded apps, and the files and commands row. */

import { type ReactNode, useEffect, useSyncExternalStore } from "react";
import type { Logger } from "../../../../logger";
import type { createScreenshotSettings } from "../../../../settings/capture/screenshot-settings";
import { Button } from "../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../ui/controls/disclosure-row/disclosure-row";
import { TroubleLine } from "../../../../ui/controls/trouble-line/trouble-line";
import { Icon } from "../../../../ui/glyph/icon/icon";
import { t } from "../../../../ui/i18n";
import { useSnapshot } from "../../../../ui/use-snapshot/use-snapshot";
import { ExcludedAppsList, type ExcludedAppsPort } from "../excluded-apps/excluded-apps-list";
import { SwitchRow } from "../switches/switch-row";
import { TabGroup } from "../tabs/tab-group";
import { MonitorList } from "./monitors/monitor-list";
import type { MonitorLoad } from "./monitors/monitor-load";

/** Whether a chat connection is set; the groups under the connect card wait for one. */
export interface ConnectionSet {
  isSet(): boolean;
  subscribe(cb: () => void): () => void;
}

interface PermissionsGroupProps {
  settings: ReturnType<typeof createScreenshotSettings>;
  monitors: MonitorLoad;
  connection: ConnectionSet;
  excludedApps: ExcludedAppsPort;
  listOpenApps: () => Promise<readonly string[]>;
  openScreenSettings?: () => void;
  revision: number;
  log: Logger;
  /** A store change while the group is mounted: loads start when a switch turns on. */
  onSettingsChange(): void;
  localAccessSection?: () => ReactNode;
}

export function PermissionsGroup({
  settings,
  monitors,
  connection,
  excludedApps,
  listOpenApps,
  openScreenSettings,
  revision,
  log,
  onSettingsChange,
  localAccessSection,
}: PermissionsGroupProps) {
  useEffect(() => settings.subscribe(onSettingsChange), [settings, onSettingsChange]);
  const enabled = useSyncExternalStore(settings.subscribe, () => settings.current().enabled);
  const allowed = useSyncExternalStore(settings.subscribe, () => settings.current().allowRequests);
  const source = useSyncExternalStore(settings.subscribe, () => settings.current().source);
  const { permission } = useSyncExternalStore(monitors.subscribe, monitors.state);
  const apps = useSnapshot(excludedApps.get, excludedApps.subscribe);
  const connected = useSyncExternalStore(connection.subscribe, connection.isSet);
  const shares = enabled || allowed;
  const denied = permission === "denied";
  return (
    // A screen that may leave stays in view before a connection too, where the capture mark links.
    <div hidden={!connected && !shares}>
      <TabGroup scope="all" title={t("settings.group_allowed")} help={t("screenshot.look_help")}>
        <div className="yui-group">
          <SwitchRow
            className="yui-screenshot-switch"
            icon={<Icon name="capture" />}
            label={t("screenshot.label")}
            ariaLabel={t("screenshot.label")}
            checked={enabled}
            onCheckedChange={(on) => {
              settings.setEnabled(on);
              log.info("screenshot_attach_toggle", { enabled: on });
            }}
          />
          <SwitchRow
            className="yui-screenshot-requests-switch"
            icon={<Icon name="eye" />}
            label={t("screenshot.request_label")}
            ariaLabel={t("screenshot.request_label")}
            checked={allowed}
            onCheckedChange={(on) => {
              settings.setAllowRequests(on);
              log.info("screenshot_request_toggle", { allowed: on });
            }}
          />
          {enabled ? (
            <DisclosureRow
              label={t("screenshot.source_label")}
              value={
                source.kind === "front_window"
                  ? t("screenshot.window_using")
                  : t("screenshot.display", { n: source.index + 1 })
              }
              tone={denied ? "danger" : undefined}
            >
              <div className="yui-stack">
                <MonitorList settings={settings} monitors={monitors} />
              </div>
            </DisclosureRow>
          ) : null}
          {shares && denied ? (
            <TroubleLine
              danger
              text={t("screenshot.permission_off")}
              fix={
                openScreenSettings ? (
                  <Button variant="link" onClick={openScreenSettings}>
                    {t("capture.action_screen_settings")}
                  </Button>
                ) : undefined
              }
            />
          ) : null}
          {shares ? (
            <DisclosureRow
              label={t("excluded_apps.label")}
              value={apps.length > 0 ? apps.join(", ") : t("playful.excluded_none")}
            >
              <ExcludedAppsList
                excludedApps={excludedApps}
                listOpenApps={listOpenApps}
                revision={revision}
                named={false}
              />
              <p className="yui-perms__note">{t("screenshot.excluded_note")}</p>
            </DisclosureRow>
          ) : null}
        </div>
        {localAccessSection?.()}
      </TabGroup>
    </div>
  );
}
