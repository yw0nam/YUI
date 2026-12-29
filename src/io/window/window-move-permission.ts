/** macOS Accessibility permission for pushing other apps' windows: read, prompt once, and open the pane. */

import { invoke } from "@tauri-apps/api/core";
import { createLogger } from "../../logger";
import { isTauri } from "../../tauri-env";
import { openPrivacySettings } from "./capture/open-screen-settings";

const log = createLogger("window-move-permission");

export type WindowMovePermissionState = "granted" | "denied" | "not_needed";

export interface WindowMovePermission {
  read(): Promise<WindowMovePermissionState>;
  request(): Promise<void>;
  openSettings(): void;
}

export function createWindowMovePermission(): WindowMovePermission {
  return {
    read: () => {
      if (!isTauri()) return Promise.resolve("not_needed");
      return invoke<WindowMovePermissionState>("window_move_permission").catch((err) => {
        log.warn("read_failed", { error: String(err) });
        return "denied";
      });
    },
    request: () => {
      if (!isTauri()) return Promise.resolve();
      return invoke<void>("request_window_move_permission").catch((err) => {
        log.warn("request_failed", { error: String(err) });
      });
    },
    openSettings: () => {
      if (!isTauri()) return;
      openPrivacySettings("accessibility");
    },
  };
}
