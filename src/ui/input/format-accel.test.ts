/**
 * format-accel.test.ts — formatAccel accelerator display formatting.
 */

import { describe, expect, it } from "vitest";
import { formatAccel, speakAccel } from "./format-accel";

describe("formatAccel", () => {
  it("renders CmdOrCtrl+Shift+Y on mac with symbols and no separator", () => {
    expect(formatAccel("CmdOrCtrl+Shift+Y", true)).toBe("⌘⇧Y");
  });

  it("renders CmdOrCtrl+Shift+Y on non-mac as Ctrl+Shift+Y", () => {
    expect(formatAccel("CmdOrCtrl+Shift+Y", false)).toBe("Ctrl+Shift+Y");
  });

  it("matches modifiers case-insensitively and normalizes casing", () => {
    expect(formatAccel("cmdorctrl+shift+y", false)).toBe("Ctrl+Shift+Y");
    expect(formatAccel("cmdorctrl+shift+y", true)).toBe("⌘⇧Y");
  });

  it("returns empty string for empty or whitespace-only input", () => {
    expect(formatAccel("", false)).toBe("");
    expect(formatAccel("   ", true)).toBe("");
  });

  it("skips empty tokens from doubled separators", () => {
    expect(formatAccel("Ctrl++Y", false)).toBe("Ctrl+Y");
  });

  it("passes unknown/symbol tokens through unchanged", () => {
    expect(formatAccel("Ctrl+*", false)).toBe("Ctrl+*");
  });

  it.each([
    ["Space", true, "Space"],
    ["Space", false, "Space"],
    ["Ctrl+Space", true, "⌃Space"],
    ["Ctrl+Space", false, "Ctrl+Space"],
    ["Super+Space", true, "⌘Space"],
  ] as const)("prints %s on %s as %s", (accel, isMac, expected) => {
    expect(formatAccel(accel, isMac)).toBe(expected);
  });
});

describe("speakAccel", () => {
  it.each([
    ["Ctrl+Alt+K", true, "Control Option K"],
    ["Ctrl+Alt+K", false, "Ctrl Alt K"],
    ["CmdOrCtrl+Shift+Y", true, "Command Shift Y"],
    ["CmdOrCtrl+Shift+Y", false, "Ctrl Shift Y"],
    ["Alt+Super+Space", true, "Option Command Space"],
    ["Super+Space", false, "Win Space"],
    ["Ctrl+Alt+Space", false, "Ctrl Alt Space"],
    ["Ctrl+Alt+Space", true, "Control Option Space"],
  ] as const)("speaks %s on %s as %s", (accel, isMac, expected) => {
    expect(speakAccel(accel, isMac)).toBe(expected);
  });
});
