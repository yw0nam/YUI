/**
 * The status label's privacy settings action: opens macOS Screen Recording or Files & Folders
 * privacy panes through the opener plugin, and is offered only in the desktop app on macOS.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import {
  openPrivacySettings,
  type PrivacyPane,
  privacySettingsOpener,
} from "./open-screen-settings";

describe("openPrivacySettings", () => {
  beforeEach(() => invoke.mockResolvedValue(undefined));

  it.each<[PrivacyPane, string]>([
    ["screen", "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"],
    ["files", "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders"],
  ])("opens the %s privacy pane and nothing else", (pane, url) => {
    openPrivacySettings(pane);

    expect(invoke).toHaveBeenCalledExactlyOnceWith("plugin:opener|open_url", { url });
  });
});

describe("privacySettingsOpener", () => {
  beforeEach(() => invoke.mockResolvedValue(undefined));

  it.each<[PrivacyPane, { tauri: boolean; mac: boolean }, string | undefined]>([
    [
      "screen",
      { tauri: true, mac: true },
      "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
    ],
    ["screen", { tauri: true, mac: false }, undefined],
    ["screen", { tauri: false, mac: true }, undefined],
    [
      "files",
      { tauri: true, mac: true },
      "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders",
    ],
    ["files", { tauri: true, mac: false }, undefined],
    ["files", { tauri: false, mac: true }, undefined],
  ])("for %s in %j returns an opener only under Tauri on macOS", (pane, env, url) => {
    const opener = privacySettingsOpener(pane, env);
    if (url === undefined) {
      expect(opener).toBeUndefined();
      return;
    }
    expect(typeof opener).toBe("function");
    opener!();
    expect(invoke).toHaveBeenCalledExactlyOnceWith("plugin:opener|open_url", { url });
  });
});
