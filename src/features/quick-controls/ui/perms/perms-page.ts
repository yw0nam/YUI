/** The Permissions page: its view, and when the monitor list loads. */

import { createElement, type ReactNode } from "react";
import type { ScreenSourceProvider } from "../../../../io/window/capture/screen-source-provider";
import type { Logger } from "../../../../logger";
import type { createScreenshotSettings } from "../../../../settings/capture/screenshot-settings";
import { type PageView, pageStack } from "../page-view";
import { createMonitorLoad } from "./monitors/monitor-load";
import { PermsPageView } from "./perms-page-view";

type ScreenshotSettingsStore = ReturnType<typeof createScreenshotSettings>;

export interface PermsPage extends PageView {
  /** Loads the monitor list once, when screenshot attach is on. */
  refresh(): void;
}

export function createPermsPage(deps: {
  settings: ScreenshotSettingsStore;
  sourceProvider: ScreenSourceProvider;
  log: Logger;
  /** Whether the panel is open; a store change loads the list only then. */
  isOpen: () => boolean;
  /** Optional local files and commands grants section rendered below Screen capture. */
  localAccessSection?: () => ReactNode;
}): PermsPage {
  const { settings, sourceProvider, log, isOpen, localAccessSection } = deps;
  const monitors = createMonitorLoad({ sourceProvider, log });

  function refresh(): void {
    if (settings.current().enabled && !monitors.isLoaded()) void monitors.load();
  }
  const onSettingsChange = (): void => {
    if (isOpen()) refresh();
  };

  return {
    view: () =>
      pageStack(() =>
        createElement(PermsPageView, {
          settings,
          monitors,
          log,
          onSettingsChange,
          localAccessSection,
        }),
      ),
    refresh,
  };
}
