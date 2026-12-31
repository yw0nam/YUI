/** YUI's login item as the system holds it: read, set, and the system settings page that lists it. */

import { invoke } from "@tauri-apps/api/core";
import { createLogger } from "../../../logger";
import { isWindows } from "../../../tauri-env";

const log = createLogger("login-item");

/** `blocked`: the user turned YUI off in the system's own settings. `unavailable`: a development build. */
export type LoginItemState = "on" | "off" | "blocked" | "unsupported" | "unavailable";

export interface LoginItem {
  read(): Promise<LoginItemState>;
  /** Resolves with the state the system then reports; rejects when it refuses the change. */
  set(on: boolean): Promise<LoginItemState>;
  /** Opens the system's own login item settings. */
  openSettings(): void;
}

// The settings window's capability lets the opener plugin open these two URLs.
const MACOS_LOGIN_ITEMS_URL = "x-apple.systempreferences:com.apple.LoginItems-Settings.extension";
const WINDOWS_STARTUP_APPS_URL = "ms-settings:startupapps";

export function createLoginItem(): LoginItem {
  return {
    read: () =>
      invoke<LoginItemState>("login_item_state").catch((err) => {
        log.warn("read_failed", { error: String(err) });
        return "unavailable";
      }),
    set: (on) => invoke<LoginItemState>("set_login_item", { on }),
    openSettings: () => {
      const url = isWindows() ? WINDOWS_STARTUP_APPS_URL : MACOS_LOGIN_ITEMS_URL;
      invoke("plugin:opener|open_url", { url }).catch((err) =>
        log.warn("open_failed", { error: String(err) }),
      );
    },
  };
}
