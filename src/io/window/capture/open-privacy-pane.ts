/** Opens a macOS privacy pane, where the user allows YUI after the OS blocked an action. */

import { invoke } from "@tauri-apps/api/core";
import { createLogger } from "../../../logger";

const log = createLogger("open-privacy-pane");

// Privacy-pane URLs the pet window's capability lets the opener plugin open.
export const PRIVACY_URLS = {
  screen: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
  mic: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  files: "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders",
} as const;

export function openPrivacyPane(url: string, tag: string): void {
  // The opener plugin's JS package is not installed for this one call, so its command is invoked directly.
  invoke("plugin:opener|open_url", { url }).catch((err) =>
    log.warn("open_failed", { tag, error: String(err) }),
  );
}

/** The opener for a status label, or undefined where the pane does not exist: outside the desktop app or off macOS. */
export function privacyPaneOpener(
  url: string,
  tag: string,
  env: { tauri: boolean; mac: boolean },
): (() => void) | undefined {
  return env.tauri && env.mac ? () => openPrivacyPane(url, tag) : undefined;
}
