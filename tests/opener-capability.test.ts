import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");

interface OpenUrlEntry {
  identifier: string;
  allow: Array<{ url: string }>;
}

const MESSAGE_CAPABILITY = "src-tauri/capabilities/message.json";
const DEFAULT_CAPABILITY = "src-tauri/capabilities/default.json";

/** Object-form `opener:allow-open-url` entries in one capability file's permissions. */
function openerEntries(file: string): OpenUrlEntry[] {
  const parsed = JSON.parse(readFileSync(join(ROOT, file), "utf8")) as {
    permissions: unknown[];
  };
  return parsed.permissions.filter(
    (p): p is OpenUrlEntry =>
      typeof p === "object" &&
      p !== null &&
      (p as OpenUrlEntry).identifier === "opener:allow-open-url",
  );
}

describe("opener capability wiring", () => {
  it("message window grants exactly one opener:allow-open-url scoped to http/https/mailto/tel", () => {
    const entries = openerEntries(MESSAGE_CAPABILITY);
    expect(entries).toHaveLength(1);
    expect(entries[0].allow).toEqual([
      { url: "http://*" },
      { url: "https://*" },
      { url: "mailto:*" },
      { url: "tel:*" },
    ]);
  });

  it("main window grants exactly one opener:allow-open-url: the web schemes and the microphone, screen recording, and files privacy URLs", () => {
    const entries = openerEntries(DEFAULT_CAPABILITY);
    expect(entries).toHaveLength(1);
    expect(entries[0].allow).toEqual([
      { url: "http://*" },
      { url: "https://*" },
      { url: "mailto:*" },
      { url: "tel:*" },
      { url: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone" },
      { url: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture" },
      { url: "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders" },
    ]);
  });

  it("settings window grants core:window:allow-close", () => {
    const parsed = JSON.parse(
      readFileSync(join(ROOT, "src-tauri/capabilities/settings.json"), "utf8"),
    ) as { permissions: unknown[] };
    expect(parsed.permissions).toContain("core:window:allow-close");
  });

  it("declares the tauri-plugin-opener dependency in Cargo.toml", () => {
    const cargo = readFileSync(join(ROOT, "src-tauri/Cargo.toml"), "utf8");
    const line = cargo.split("\n").find((l) => l.startsWith("tauri-plugin-opener ="));
    expect(line).toBeDefined();
  });

  it("initializes the opener plugin in plugins.rs", () => {
    const plugins = readFileSync(join(ROOT, "src-tauri/src/plugins.rs"), "utf8");
    expect(plugins).toContain("tauri_plugin_opener::init()");
  });
});
