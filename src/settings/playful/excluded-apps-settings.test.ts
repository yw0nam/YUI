import { describe, expect, it, vi } from "vitest";
import type { PersistedStorage } from "../persisted-store";
import { createExcludedAppsSettings } from "./excluded-apps-settings";

function memoryStorage(initial: unknown = null) {
  let raw: unknown = initial;
  const saves: string[][] = [];
  const storage: PersistedStorage<string[]> = {
    load: () => raw as string[] | null,
    save: (apps) => {
      saves.push([...apps]);
      raw = [...apps];
    },
  };
  return {
    storage,
    raw: () => raw,
    saves,
    setRaw: (next: unknown) => {
      raw = next;
    },
  };
}

describe("createExcludedAppsSettings", () => {
  it("defaults to an empty list when storage holds no valid array", () => {
    expect(createExcludedAppsSettings({ storage: memoryStorage().storage }).get()).toEqual([]);
    expect(
      createExcludedAppsSettings({ storage: memoryStorage({ apps: ["Slack"] }).storage }).get(),
    ).toEqual([]);
    expect(createExcludedAppsSettings({ storage: memoryStorage("Slack").storage }).get()).toEqual(
      [],
    );
  });

  it("trims, drops blanks, dedupes case-insensitively and caps at 64 on load", () => {
    const loaded = [
      " Slack ",
      "slack",
      "",
      "   ",
      "Blender",
      ...Array.from({ length: 70 }, (_, i) => `App ${i}`),
    ];
    const store = createExcludedAppsSettings({ storage: memoryStorage(loaded).storage });
    expect(store.get()).toEqual([
      "Slack",
      "Blender",
      ...Array.from({ length: 62 }, (_, i) => `App ${i}`),
    ]);
  });

  it("adds trimmed apps, ignores blanks, dedupes case-insensitively, and caps at 64", () => {
    const memory = memoryStorage();
    const store = createExcludedAppsSettings({ storage: memory.storage });
    store.add("  Slack  ");
    store.add("slack");
    store.add("   ");
    store.add("");
    expect(store.get()).toEqual(["Slack"]);
    expect(memory.raw()).toEqual(["Slack"]);
    expect(memory.saves).toEqual([["Slack"]]);

    for (let i = 0; i < 70; i++) store.add(`App ${i}`);
    expect(store.get()).toHaveLength(64);
    expect(store.get()[0]).toBe("Slack");
    expect(store.get()[63]).toBe("App 62");
    expect(store.includes("app 62")).toBe(true);
    expect(store.includes("App 63")).toBe(false);
    expect(memory.saves).toHaveLength(64);
  });

  it("removes case-insensitively and matches includes on trimmed non-empty names", () => {
    const memory = memoryStorage(["Slack", "Blender"]);
    const store = createExcludedAppsSettings({ storage: memory.storage });
    store.remove(" slack ");
    expect(store.get()).toEqual(["Blender"]);
    store.remove("missing");
    expect(store.get()).toEqual(["Blender"]);
    expect(store.includes(" blender ")).toBe(true);
    expect(store.includes("Blender")).toBe(true);
    expect(store.includes("Slack")).toBe(false);
    expect(store.includes(null)).toBe(false);
    expect(store.includes(undefined)).toBe(false);
    expect(store.includes("")).toBe(false);
    expect(store.includes("   ")).toBe(false);
  });

  it("persists edits, replaces with set sanitized, and reloads another window's write", () => {
    const memory = memoryStorage();
    const windowA = createExcludedAppsSettings({ storage: memory.storage });
    const windowB = createExcludedAppsSettings({ storage: memory.storage });
    const seen = vi.fn();
    windowA.subscribe(seen);

    windowA.add("Slack");
    expect(memory.raw()).toEqual(["Slack"]);
    expect(seen).toHaveBeenLastCalledWith(["Slack"]);

    windowB.add("Blender");
    expect(memory.raw()).toEqual(["Slack", "Blender"]);
    expect(seen).toHaveBeenCalledTimes(1);

    windowA.reloadFromStorage();
    expect(windowA.get()).toEqual(["Slack", "Blender"]);
    expect(seen).toHaveBeenCalledTimes(2);
    windowA.reloadFromStorage();
    expect(seen).toHaveBeenCalledTimes(2);

    windowA.set([" OBS ", "obs", "", "Xcode"]);
    expect(windowA.get()).toEqual(["OBS", "Xcode"]);
    expect(memory.raw()).toEqual(["OBS", "Xcode"]);
    expect(seen).toHaveBeenCalledTimes(3);
    windowA.set(["OBS", "Xcode"]);
    expect(seen).toHaveBeenCalledTimes(3);
  });
});
