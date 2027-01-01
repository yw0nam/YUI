/** What she may see and touch: the group on the Connection tab, and when its screen loads run. */

import { createElement, type ReactNode } from "react";
import type { ScreenSourceProvider } from "../../../../io/window/capture/screen-source-provider";
import type { Logger } from "../../../../logger";
import type { createScreenshotSettings } from "../../../../settings/capture/screenshot-settings";
import type { ExcludedAppsPort } from "../excluded-apps/excluded-apps-list";
import { createPageRevision, type PageView } from "../page-view";
import { createMonitorLoad } from "./monitors/monitor-load";
import { type ConnectionSet, PermissionsGroup } from "./permissions-group";

export interface Permissions extends PageView {
  /** Bumps excluded-apps open list and loads the needed screen info when a screen may leave. */
  refresh(): void;
  /** Re-reads screen recording permission when the Connection tab is entered. */
  entered(): void;
}

const NO_OPEN_APPS = async (): Promise<readonly string[]> => [];

export function createPermissions(deps: {
  settings: ReturnType<typeof createScreenshotSettings>;
  sourceProvider: ScreenSourceProvider;
  connection: ConnectionSet;
  excludedApps: ExcludedAppsPort;
  listOpenApps?: () => Promise<readonly string[]>;
  /** Opens the macOS Screen Recording pane; absent where there is none. */
  openScreenSettings?: () => void;
  log: Logger;
  /** Optional files and commands row under the screen rows. */
  localAccessSection?: () => ReactNode;
}): Permissions {
  const {
    settings,
    sourceProvider,
    connection,
    excludedApps,
    listOpenApps = NO_OPEN_APPS,
    openScreenSettings,
    log,
    localAccessSection,
  } = deps;
  const monitors = createMonitorLoad({ sourceProvider, log });
  const revision = createPageRevision();
  let prev = settings.current();

  function refresh(): void {
    revision.bump();
    const { enabled, allowRequests } = settings.current();
    if (enabled) {
      if (!monitors.isLoaded()) void monitors.load();
      void monitors.loadSupport();
    }
    if (enabled || allowRequests) void monitors.loadPermission();
  }

  function entered(): void {
    const { enabled, allowRequests } = settings.current();
    if (enabled || allowRequests) void monitors.loadPermission();
  }

  function onSettingsChange(): void {
    const next = settings.current();
    const turnedEnabled = !prev.enabled && next.enabled;
    const turnedAllowed = !prev.allowRequests && next.allowRequests;
    prev = next;
    if (turnedEnabled) {
      if (!monitors.isLoaded()) void monitors.load();
      void monitors.loadSupport();
    }
    if (turnedEnabled || turnedAllowed) void monitors.loadPermission();
  }

  return {
    view: () =>
      revision.view((rev) =>
        createElement(PermissionsGroup, {
          settings,
          monitors,
          connection,
          excludedApps,
          listOpenApps,
          openScreenSettings,
          revision: rev,
          log,
          onSettingsChange,
          localAccessSection,
        }),
      ),
    refresh,
    entered,
  };
}
