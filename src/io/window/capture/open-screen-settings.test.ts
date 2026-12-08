/**
 * The status label's Open screen settings action: it opens the macOS Screen Recording privacy pane
 * through the opener plugin, and is offered only to the desktop app on macOS.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import {
  filesSettingsOpener,
  openFilesSettings,
  openScreenSettings,
  screenSettingsOpener,
} from "./open-screen-settings";

describe("openScreenSettings", () => {
  beforeEach(() => invoke.mockResolvedValue(undefined));

  it("opens the Screen Recording privacy pane and nothing else", () => {
    openScreenSettings();

    expect(invoke).toHaveBeenCalledExactlyOnceWith("plugin:opener|open_url", {
      url: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
    });
  });
});

describe("screenSettingsOpener", () => {
  it.each([
    [{ tauri: true, mac: true }, true],
    [{ tauri: true, mac: false }, false],
    [{ tauri: false, mac: true }, false],
  ])("for %j is %s", (env, offered) => {
    expect(screenSettingsOpener(env)).toBe(offered ? openScreenSettings : undefined);
  });
});

describe("openFilesSettings", () => {
  beforeEach(() => invoke.mockResolvedValue(undefined));

  it("opens the Files and Folders privacy pane and nothing else", () => {
    openFilesSettings();

    expect(invoke).toHaveBeenCalledExactlyOnceWith("plugin:opener|open_url", {
      url: "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders",
    });
  });

  it("offers openFilesSettings only under Tauri on macOS", () => {
    expect([
      filesSettingsOpener({ tauri: true, mac: true }),
      filesSettingsOpener({ tauri: true, mac: false }),
      filesSettingsOpener({ tauri: false, mac: true }),
    ]).toEqual([openFilesSettings, undefined, undefined]);
  });
});
