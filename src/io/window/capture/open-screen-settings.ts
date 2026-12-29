/** Opens macOS privacy panes where the user allows YUI after a blocked screen capture or folder access. */

import { invoke } from "@tauri-apps/api/core";
import { createLogger } from "../../../logger";

const log = createLogger("open-screen-settings");

// Privacy-pane URLs the pet window's capability lets the opener plugin open; the settings window's lets it open `screen` and `accessibility`.
const PRIVACY_PANE_URLS = {
  screen: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
  files: "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders",
  accessibility: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
} as const;

export type PrivacyPane = keyof typeof PRIVACY_PANE_URLS;

export function openPrivacySettings(pane: PrivacyPane): void {
  // The opener plugin's JS package is not installed for this one call, so its command is invoked directly.
  invoke("plugin:opener|open_url", { url: PRIVACY_PANE_URLS[pane] }).catch((err) =>
    log.warn("open_failed", { error: String(err) }),
  );
}

/** The privacy-pane opener for a notice or a settings row, or undefined outside the desktop app or off macOS. */
export function privacySettingsOpener(
  pane: PrivacyPane,
  env: { tauri: boolean; mac: boolean },
): (() => void) | undefined {
  return env.tauri && env.mac ? () => openPrivacySettings(pane) : undefined;
}
