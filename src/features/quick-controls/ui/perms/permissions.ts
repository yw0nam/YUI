/** What she may see and touch: the group on the Connection tab, and when the monitor list loads. */

import { createElement, type ReactNode } from "react";
import type { ScreenSourceProvider } from "../../../../io/window/capture/screen-source-provider";
import type { Logger } from "../../../../logger";
import type { createScreenshotSettings } from "../../../../settings/capture/screenshot-settings";
import type { PageView } from "../page-view";
import { createMonitorLoad } from "./monitors/monitor-load";
import { type ConnectionSet, PermissionsGroup } from "./permissions-group";

export interface Permissions extends PageView {
  /** Loads the monitor list once, when a screen may leave the computer. */
  refresh(): void;
}

export function createPermissions(deps: {
  settings: ReturnType<typeof createScreenshotSettings>;
  sourceProvider: ScreenSourceProvider;
  connection: ConnectionSet;
  log: Logger;
  /** Optional files and commands row under the screen rows. */
  localAccessSection?: () => ReactNode;
}): Permissions {
  const { settings, sourceProvider, connection, log, localAccessSection } = deps;
  const monitors = createMonitorLoad({ sourceProvider, log });

  function refresh(): void {
    const { enabled, allowRequests } = settings.current();
    if ((enabled || allowRequests) && !monitors.isLoaded()) void monitors.load();
  }

  return {
    view: () =>
      createElement(PermissionsGroup, {
        settings,
        monitors,
        connection,
        log,
        onSettingsChange: refresh,
        localAccessSection,
      }),
    refresh,
  };
}
