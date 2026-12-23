/** The notebook above her head and its menu: what both tell now, and what their picks do. */

import type { ActivityClient } from "../../../io/activity/activity-client";
import type { MenuRows } from "../../../io/bridge/settings-bridge";
import type { SettingsPage } from "../../../settings/panels/settings-pages";
import type { SettingsStores } from "../../../settings/settings-stores";
import type { NoticingTellSource } from "../../../ui/chips/noticing-tell";

export interface NoticingSignDeps {
  settings: Pick<
    SettingsStores,
    "noticingSettings" | "decisionHealthSettings" | "excludedAppsSettings"
  >;
  activity: Pick<ActivityClient, "status" | "deleteSince" | "deleteAll">;
  /** Whether noticing stands in for the screen changes now. */
  takesOver(): boolean;
  /** The app last in front that is not YUI. */
  frontApp(): string | undefined;
  openSettings(page: SettingsPage): void;
  /** Opens the macOS Screen Recording pane; absent where there is none. */
  openScreenSettings?: () => void;
  openUrl(url: string): Promise<void>;
  register: (dispose: () => void) => void;
}

export interface NoticingSign {
  /** The menu's side of a pet window's opener. */
  menu: {
    read(): MenuRows;
    pick(id: string): void | Promise<void>;
    subscribe(cb: () => void): () => void;
    anchor(): { head: number; chest: { x: number; y: number } };
    opened(): void;
    closed(): void;
  };
  /** The status label's notebook, whose press runs `openMenu`. */
  tell(openMenu: () => void): NoticingTellSource;
}

export function createNoticingSign(_deps: NoticingSignDeps): NoticingSign {
  return {
    menu: {
      read: () => ({ label: "", rows: [], announcement: "" }),
      pick() {},
      subscribe: () => () => {},
      anchor: () => ({ head: 0, chest: { x: 0, y: 0 } }),
      opened() {},
      closed() {},
    },
    tell: () => ({ get: () => null, subscribe: () => () => {}, onPress() {} }),
  };
}
