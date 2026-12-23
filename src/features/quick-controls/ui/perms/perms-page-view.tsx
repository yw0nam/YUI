/** The Permissions page: the screenshot attach and screen request switches, and the screen source list under the first. */

import { type ReactNode, useEffect, useSyncExternalStore } from "react";
import type { Logger } from "../../../../logger";
import type { createScreenshotSettings } from "../../../../settings/capture/screenshot-settings";
import { Icon } from "../../../../ui/glyph/icon/icon";
import { t } from "../../../../ui/i18n";
import { SwitchRow } from "../switches/switch-row";
import { MonitorList } from "./monitors/monitor-list";
import type { MonitorLoad } from "./monitors/monitor-load";

type ScreenshotSettingsStore = ReturnType<typeof createScreenshotSettings>;

export function PermsPageView({
  settings,
  monitors,
  log,
  onSettingsChange,
  localAccessSection,
}: {
  settings: ScreenshotSettingsStore;
  monitors: MonitorLoad;
  log: Logger;
  /** A store change while the page is mounted: the list loads if the panel is open. */
  onSettingsChange(): void;
  /** Optional Local files and commands section rendered below Screen capture. */
  localAccessSection?: () => ReactNode;
}): ReactNode {
  useEffect(() => settings.subscribe(onSettingsChange), [settings, onSettingsChange]);
  const enabled = useSyncExternalStore(settings.subscribe, () => settings.current().enabled);
  const allowed = useSyncExternalStore(settings.subscribe, () => settings.current().allowRequests);
  return (
    <>
      <div className="yui-sec">
        <div className="yui-group">
          <SwitchRow
            className="yui-screenshot-switch"
            icon={<Icon name="capture" />}
            label={t("screenshot.label")}
            sub={t(enabled ? "screenshot.foot_on" : "screenshot.foot_off")}
            ariaLabel={t("screenshot.label")}
            checked={enabled}
            onCheckedChange={(on) => {
              settings.setEnabled(on);
              log.info("screenshot_attach_toggle", { enabled: on });
              if (on && !monitors.isLoaded()) void monitors.load();
            }}
          />
          <div className="yui-stack yui-source" data-on={enabled}>
            <span className="yui-row__label">{t("screenshot.source_label")}</span>
            <MonitorList settings={settings} monitors={monitors} />
          </div>
          <SwitchRow
            className="yui-screenshot-requests-switch"
            icon={<Icon name="eye" />}
            label={t("screenshot.request_label")}
            sub={t(allowed ? "screenshot.request_foot_on" : "screenshot.request_foot_off")}
            ariaLabel={t("screenshot.request_label")}
            checked={allowed}
            onCheckedChange={(on) => {
              settings.setAllowRequests(on);
              log.info("screenshot_request_toggle", { allowed: on });
            }}
          />
        </div>
      </div>
      {localAccessSection?.()}
    </>
  );
}
