/** What the user allows: the two screen switches, the screen they send, and the files and commands row. */

import { type ReactNode, useEffect, useSyncExternalStore } from "react";
import type { Logger } from "../../../../logger";
import type { createScreenshotSettings } from "../../../../settings/capture/screenshot-settings";
import { DisclosureRow } from "../../../../ui/controls/disclosure-row/disclosure-row";
import { Icon } from "../../../../ui/glyph/icon/icon";
import { t } from "../../../../ui/i18n";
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
  log: Logger;
  /** A store change while the group is mounted: the monitor list loads once it is needed. */
  onSettingsChange(): void;
  localAccessSection?: () => ReactNode;
}

export function PermissionsGroup({
  settings,
  monitors,
  connection,
  log,
  onSettingsChange,
  localAccessSection,
}: PermissionsGroupProps) {
  useEffect(() => settings.subscribe(onSettingsChange), [settings, onSettingsChange]);
  const enabled = useSyncExternalStore(settings.subscribe, () => settings.current().enabled);
  const allowed = useSyncExternalStore(settings.subscribe, () => settings.current().allowRequests);
  const source = useSyncExternalStore(settings.subscribe, () => settings.current().source);
  const connected = useSyncExternalStore(connection.subscribe, connection.isSet);
  const shares = enabled || allowed;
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
          {shares ? (
            <DisclosureRow
              label={t("screenshot.source_label")}
              value={
                source.kind === "monitor"
                  ? t("screenshot.display", { n: source.index + 1 })
                  : undefined
              }
            >
              <div className="yui-stack">
                <MonitorList settings={settings} monitors={monitors} />
              </div>
            </DisclosureRow>
          ) : null}
        </div>
        {localAccessSection?.()}
      </TabGroup>
    </div>
  );
}
