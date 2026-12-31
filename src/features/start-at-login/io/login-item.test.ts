/** login-item.test.ts — the login item's Tauri calls: the system settings page per system, and a failed read. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { createLoginItem } from "./login-item";

beforeEach(() => {
  invoke.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createLoginItem", () => {
  it.each([
    ["MacIntel", "x-apple.systempreferences:com.apple.LoginItems-Settings.extension"],
    ["Win32", "ms-settings:startupapps"],
  ])("opens the login item settings on %s and nothing else", (platform, url) => {
    vi.stubGlobal("navigator", { platform, userAgent: "" });
    createLoginItem().openSettings();

    expect(invoke).toHaveBeenCalledExactlyOnceWith("plugin:opener|open_url", { url });
  });

  it("reads as unavailable when the call fails", async () => {
    invoke.mockRejectedValue(new Error("not allowed"));

    expect(await createLoginItem().read()).toBe("unavailable");
  });
});
