/** Opens macOS privacy panes where the user allows YUI after a blocked screen capture or folder access. */

import { invoke } from "@tauri-apps/api/core";
import { createLogger } from "../../../logger";

const log = createLogger("open-screen-settings");

// Privacy-pane URLs the pet window's capability lets the opener plugin open.
const SCREEN_RECORDING_SETTINGS_URL =
  "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture";
const FILES_SETTINGS_URL =
  "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders";

function openPrivacyPane(url: string): void {
  // The opener plugin's JS package is not installed for this one call, so its command is invoked directly.
  invoke("plugin:opener|open_url", { url }).catch((err) =>
    log.warn("open_failed", { error: String(err) }),
  );
}

export function openScreenSettings(): void {
  openPrivacyPane(SCREEN_RECORDING_SETTINGS_URL);
}

/** The opener for the status label, or undefined where the pane does not exist: outside the desktop app or off macOS. */
export function screenSettingsOpener(env: {
  tauri: boolean;
  mac: boolean;
}): (() => void) | undefined {
  return env.tauri && env.mac ? openScreenSettings : undefined;
}

export function openFilesSettings(): void {
  openPrivacyPane(FILES_SETTINGS_URL);
}

/** The Files & Folders pane opener for the status label, or undefined outside the desktop app or off macOS. */
export function filesSettingsOpener(env: {
  tauri: boolean;
  mac: boolean;
}): (() => void) | undefined {
  return env.tauri && env.mac ? openFilesSettings : undefined;
}
