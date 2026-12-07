/** Opens the macOS Screen Recording privacy pane, where the user allows YUI after a blocked capture. */

import { openPrivacyPane, PRIVACY_URLS, privacyPaneOpener } from "./open-privacy-pane";

export function openScreenSettings(): void {
  openPrivacyPane(PRIVACY_URLS.screen, "screen");
}

/** The opener for the status label, or undefined where the pane does not exist: outside the desktop app or off macOS. */
export function screenSettingsOpener(env: {
  tauri: boolean;
  mac: boolean;
}): (() => void) | undefined {
  return privacyPaneOpener(PRIVACY_URLS.screen, "screen", env) ? openScreenSettings : undefined;
}
