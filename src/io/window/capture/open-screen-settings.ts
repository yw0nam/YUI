/** Opens the macOS Screen Recording privacy pane, where the user allows YUI after a blocked capture. */

import { invoke } from "@tauri-apps/api/core";
import { createLogger } from "../../../logger";

const log = createLogger("open-screen-settings");

// A privacy-pane URL the pet window's capability lets the opener plugin open.
const SCREEN_RECORDING_SETTINGS_URL =
  "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture";

export function openScreenSettings(): void {
  // The opener plugin's JS package is not installed for this one call, so its command is invoked directly.
  invoke("plugin:opener|open_url", { url: SCREEN_RECORDING_SETTINGS_URL }).catch((err) =>
    log.warn("open_failed", { error: String(err) }),
  );
}

/** The opener for the status label, or undefined where the pane does not exist: outside the desktop app or off macOS. */
export function screenSettingsOpener(env: {
  tauri: boolean;
  mac: boolean;
}): (() => void) | undefined {
  return env.tauri && env.mac ? openScreenSettings : undefined;
}

export function openFilesSettings(): void {}

export function filesSettingsOpener(_env: {
  tauri: boolean;
  mac: boolean;
}): (() => void) | undefined {
  return undefined;
}
