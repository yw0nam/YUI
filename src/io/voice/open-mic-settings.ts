/** Opens the macOS Microphone privacy pane, where the user allows YUI after a blocked mic. */

import {
  openPrivacyPane,
  PRIVACY_URLS,
  privacyPaneOpener,
} from "../window/capture/open-privacy-pane";

export function openMicSettings(): void {
  openPrivacyPane(PRIVACY_URLS.mic, "mic");
}

/** The opener for the status label, or undefined where the pane does not exist: outside the desktop app or off macOS. */
export function micSettingsOpener(env: { tauri: boolean; mac: boolean }): (() => void) | undefined {
  return privacyPaneOpener(PRIVACY_URLS.mic, "mic", env) ? openMicSettings : undefined;
}
