import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPresetRegistry } from "./preset-registry";

let map: Map<string, string>;

beforeEach(() => {
  map = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
    removeItem: (k: string) => map.delete(k),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function seedPresets(active: string, list: Array<{ id: string; name: string }>): void {
  map.set("yui.presets", JSON.stringify({ active, list }));
}

describe("createPresetRegistry", () => {
  it("starts an installation without presets on the default preset", () => {
    const registry = createPresetRegistry();

    expect(registry.get()).toEqual({
      active: "default",
      list: [{ id: "default", name: "default" }],
    });
  });

  it.each([
    ["default", "yui."],
    ["aaaa0001", "yui.aaaa0001."],
  ])("create copies the settings of the active preset %s and none of its conversation", (active, prefix) => {
    seedPresets(active, [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    for (const rest of [
      "endpoints",
      "chat-key",
      "agent",
      "tts",
      "tts-key",
      "speaker",
      "vrm",
      "filler",
      "tts-params",
      "camera",
      "message-window",
      "chat-id",
      "chat_transcript",
      "context-history",
      "session_diagnostics",
      "previous-turn",
    ]) {
      map.set(`${prefix}${rest}`, `${rest}-value`);
    }
    map.set("yui.vrm.user", "[]");
    const registry = createPresetRegistry({ newId: () => "bbbb0002" });

    expect(registry.create("perlica")).toBe("bbbb0002");

    const copied = [...map.keys()].filter((k) => k.startsWith("yui.bbbb0002.")).sort();
    expect(copied).toEqual([
      "yui.bbbb0002.agent",
      "yui.bbbb0002.camera",
      "yui.bbbb0002.chat-key",
      "yui.bbbb0002.endpoints",
      "yui.bbbb0002.filler",
      "yui.bbbb0002.speaker",
      "yui.bbbb0002.tts",
      "yui.bbbb0002.tts-key",
      "yui.bbbb0002.tts-params",
      "yui.bbbb0002.vrm",
    ]);
    expect(map.get("yui.bbbb0002.endpoints")).toBe("endpoints-value");
    expect(registry.get()).toEqual({
      active,
      list: [
        { id: "default", name: "default" },
        { id: "aaaa0001", name: "natsume" },
        { id: "bbbb0002", name: "perlica" },
      ],
    });
  });

  it("create copies the preset under ?edit= and not the active one", () => {
    seedPresets("aaaa0001", [
      { id: "aaaa0001", name: "natsume" },
      { id: "cccc0003", name: "kiri" },
    ]);
    map.set("yui.aaaa0001.tts", "active-tts");
    map.set("yui.cccc0003.tts", "edited-tts");
    vi.stubGlobal("location", { search: "?edit=cccc0003" });
    const registry = createPresetRegistry({ newId: () => "bbbb0002" });

    registry.create("perlica");

    expect(map.get("yui.bbbb0002.tts")).toBe("edited-tts");
  });

  it.each(["default", "natsume", "   "])("create refuses the name %j", (name) => {
    seedPresets("default", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    const registry = createPresetRegistry({ newId: () => "bbbb0002" });

    expect(registry.create(name)).toBeNull();
    expect(registry.get().list).toHaveLength(2);
  });

  it.each([
    "everyone",
    "Here",
    " ALL ",
  ])("create and rename refuse the reserved name %j", (name) => {
    seedPresets("default", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    const registry = createPresetRegistry({ newId: () => "bbbb0002" });

    expect(registry.create(name)).toBeNull();
    expect(registry.rename("aaaa0001", name)).toBe(false);
    expect(registry.get().list.map((e) => e.name)).toEqual(["default", "natsume"]);
  });

  it("rename changes a preset's name, the default one included, and refuses a taken name", () => {
    seedPresets("default", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    const registry = createPresetRegistry();

    expect(registry.rename("default", "home")).toBe(true);
    expect(registry.rename("aaaa0001", "home")).toBe(false);

    expect(registry.get().list).toEqual([
      { id: "default", name: "home" },
      { id: "aaaa0001", name: "natsume" },
    ]);
  });

  it("remove deletes only that preset's keys and leaves shared keys and other presets", () => {
    seedPresets("default", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
      { id: "bbbb0002", name: "perlica" },
    ]);
    map.set("yui.aaaa0001.message-window", '{"mode":"popped"}');
    map.set("yui.aaaa0001.endpoints", "{}");
    map.set("yui.aaaa0001.chat_transcript", "[]");
    map.set("yui.bbbb0002.endpoints", "{}");
    map.set("yui.endpoints", "{}");
    map.set("yui.vrm.user", "[]");
    const registry = createPresetRegistry();

    expect(registry.remove("aaaa0001")).toBe(true);

    expect([...map.keys()].filter((k) => k !== "yui.presets").sort()).toEqual([
      "yui.bbbb0002.endpoints",
      "yui.endpoints",
      "yui.vrm.user",
    ]);
    expect(registry.get().list).toEqual([
      { id: "default", name: "default" },
      { id: "bbbb0002", name: "perlica" },
    ]);
  });

  it.each([
    ["the default preset", "default"],
    ["the active preset", "aaaa0001"],
  ])("remove refuses %s", (_label, id) => {
    seedPresets("aaaa0001", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    const registry = createPresetRegistry();

    expect(registry.remove(id)).toBe(false);
    expect(registry.get().list).toHaveLength(2);
  });

  it("activate stores the active id under yui.presets and ignores an unknown id", () => {
    seedPresets("default", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    const registry = createPresetRegistry();

    registry.activate("cccc0003");
    registry.activate("aaaa0001");

    expect(JSON.parse(map.get("yui.presets")!).active).toBe("aaaa0001");
  });

  it("keeps a preset another window created when this window edits from an older list", () => {
    seedPresets("default", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    const settingsWindow = createPresetRegistry({ newId: () => "bbbb0002" });
    const petWindow = createPresetRegistry();

    settingsWindow.create("perlica");
    petWindow.rename("aaaa0001", "natsu");

    expect(JSON.parse(map.get("yui.presets")!).list).toEqual([
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsu" },
      { id: "bbbb0002", name: "perlica" },
    ]);
  });

  it("setThumbnail stores the URL on the entry and refuses an unknown id", () => {
    seedPresets("default", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    const registry = createPresetRegistry();

    expect(registry.setThumbnail("aaaa0001", "asset://x/a.png")).toBe(true);
    expect(registry.get().list.find((e) => e.id === "aaaa0001")?.thumbnail).toBe("asset://x/a.png");
    expect(registry.setThumbnail("bbbb0002", "asset://x/b.png")).toBe(false);
  });

  it("rename carries the thumbnail", () => {
    seedPresets("default", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    const registry = createPresetRegistry();
    registry.setThumbnail("aaaa0001", "asset://x/a.png");

    expect(registry.rename("aaaa0001", "mio")).toBe(true);
    expect(registry.get().list.find((e) => e.id === "aaaa0001")).toEqual({
      id: "aaaa0001",
      name: "mio",
      thumbnail: "asset://x/a.png",
    });
  });

  it("rename keeps the crop, and a later pick without one drops it", () => {
    seedPresets("default", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    const registry = createPresetRegistry();
    registry.setThumbnail("aaaa0001", "asset://x/a.png", { x: 0.1, y: 0.2, size: 0.5 });

    registry.rename("aaaa0001", "mio");
    expect(registry.get().list[1]).toEqual({
      id: "aaaa0001",
      name: "mio",
      thumbnail: "asset://x/a.png",
      crop: { x: 0.1, y: 0.2, size: 0.5 },
    });

    registry.setThumbnail("aaaa0001", "asset://x/b.png");
    expect(registry.get().list[1]).toEqual({
      id: "aaaa0001",
      name: "mio",
      thumbnail: "asset://x/b.png",
    });
  });

  it("keeps the stored crop isolated from the passed and the read copies", () => {
    seedPresets("default", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    const registry = createPresetRegistry();
    const crop = { x: 0.1, y: 0.2, size: 0.5 };
    registry.setThumbnail("aaaa0001", "asset://x/a.png", crop);

    crop.x = 0.9;
    registry.get().list[1].crop!.y = 0.9;

    expect(registry.get().list[1].crop).toEqual({ x: 0.1, y: 0.2, size: 0.5 });
  });

  it("setPortrait stores a portrait on a preset with no photo and clears it with null", () => {
    seedPresets("default", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    const registry = createPresetRegistry();

    expect(registry.setPortrait("aaaa0001", "asset://x/head.png")).toBe(true);
    expect(registry.get().list.find((e) => e.id === "aaaa0001")).toEqual({
      id: "aaaa0001",
      name: "natsume",
      portrait: "asset://x/head.png",
    });

    expect(registry.setPortrait("aaaa0001", null)).toBe(true);
    expect(registry.get().list.find((e) => e.id === "aaaa0001")).toEqual({
      id: "aaaa0001",
      name: "natsume",
    });
  });

  it("setPortrait refuses an unknown preset and one with a photo, storing nothing", () => {
    seedPresets("default", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    const registry = createPresetRegistry();
    registry.setThumbnail("aaaa0001", "asset://x/a.png");

    expect(registry.setPortrait("bbbb0002", "asset://x/head.png")).toBe(false);
    expect(registry.setPortrait("aaaa0001", "asset://x/head.png")).toBe(false);
    expect(registry.get().list.find((e) => e.id === "aaaa0001")).toEqual({
      id: "aaaa0001",
      name: "natsume",
      thumbnail: "asset://x/a.png",
    });
  });

  it("setThumbnail drops the portrait", () => {
    seedPresets("default", [{ id: "aaaa0001", name: "natsume" }]);
    const registry = createPresetRegistry();
    registry.setPortrait("aaaa0001", "asset://x/head.png");
    expect(registry.get().list.find((e) => e.id === "aaaa0001")?.portrait).toBe(
      "asset://x/head.png",
    );

    registry.setThumbnail("aaaa0001", "asset://x/a.png");

    expect(registry.get().list.find((e) => e.id === "aaaa0001")).toEqual({
      id: "aaaa0001",
      name: "natsume",
      thumbnail: "asset://x/a.png",
    });
  });

  it("rename keeps the portrait", () => {
    seedPresets("default", [{ id: "aaaa0001", name: "natsume" }]);
    const registry = createPresetRegistry();
    registry.setPortrait("aaaa0001", "asset://x/head.png");

    expect(registry.rename("aaaa0001", "mio")).toBe(true);

    expect(registry.get().list.find((e) => e.id === "aaaa0001")).toEqual({
      id: "aaaa0001",
      name: "mio",
      portrait: "asset://x/head.png",
    });
  });

  it("a portrait survives a reload from storage", () => {
    seedPresets("default", [{ id: "aaaa0001", name: "natsume" }]);
    const first = createPresetRegistry();
    first.setPortrait("aaaa0001", "asset://x/head.png");

    const second = createPresetRegistry();

    expect(second.get().list.find((e) => e.id === "aaaa0001")?.portrait).toBe("asset://x/head.png");
  });

  it("create does not copy the portrait", () => {
    seedPresets("default", [{ id: "aaaa0001", name: "natsume" }]);
    const registry = createPresetRegistry({ newId: () => "bbbb0002" });
    registry.setPortrait("default", "asset://x/head.png");
    expect(registry.get().list.find((e) => e.id === "default")?.portrait).toBe(
      "asset://x/head.png",
    );

    expect(registry.create("perlica")).toBe("bbbb0002");

    expect(registry.get().list.find((e) => e.id === "bbbb0002")).toEqual({
      id: "bbbb0002",
      name: "perlica",
    });
  });

  it("remove deletes the preset's pending greeting key", () => {
    seedPresets("default", [
      { id: "default", name: "default" },
      { id: "aaaa0001", name: "natsume" },
    ]);
    map.set("yui.aaaa0001.greeting-pending", "1");
    const registry = createPresetRegistry();

    expect(registry.remove("aaaa0001")).toBe(true);
    expect(map.has("yui.aaaa0001.greeting-pending")).toBe(false);
  });
});

it.each([
  "open",
  "pet",
  "settings",
  "message",
])("refuses removing or activating a %s preset", (mode) => {
  seedPresets("default", [{ id: "aaaa0001", name: "natsume" }]);
  map.set("yui.aaaa0001.endpoints", "{}");
  if (mode === "open") map.set("yui.windows", JSON.stringify({ open: ["aaaa0001"] }));
  else map.set(`yui.live-window.${mode}-aaaa0001`, "1");
  const registry = createPresetRegistry();
  expect(registry.remove("aaaa0001")).toBe(false);
  expect(registry.activate("aaaa0001")).toBe(false);
  expect(map.get("yui.aaaa0001.endpoints")).toBe("{}");
  expect(registry.get().active).toBe("default");
});
