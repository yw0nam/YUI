// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { createConfiguredBootstrap } from "./bootstrap-configured";
import { wireTurnCore } from "./turn/turn-core";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => 0) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("./turn/turn-core", () => ({
  wireTurnCore: vi.fn<typeof import("./turn/turn-core").wireTurnCore>(),
}));
afterEach(() => vi.unstubAllGlobals());
it.each([
  [
    true,
    false,
    [
      "rate_relation",
      "set_mood",
      "address_character",
      "body_action",
      "yui_look_screen",
      "yui_run",
      "yui_read_file",
      "yui_search_files",
      "yui_write_file",
      "yui_edit_file",
      "yui_exec",
    ],
  ],
  [
    true,
    true,
    [
      "rate_relation",
      "set_mood",
      "address_character",
      "yui_run",
      "yui_read_file",
      "yui_search_files",
      "yui_write_file",
      "yui_edit_file",
      "yui_exec",
    ],
  ],
  [false, false, ["rate_relation", "set_mood", "address_character"]],
])("a pet window (tauri: %s, bound: %s) declares %j", async (tauri, bound, names) => {
  vi.stubGlobal("__TAURI_INTERNALS__", tauri ? {} : undefined);
  vi.mocked(wireTurnCore).mockImplementation(async () => {
    throw Error("stop after tool composition");
  });
  const settings = {
    sttSettings: { get: () => ({ enabled: false }), setEnabled: () => {} },
    screenshotSettings: { get: () => ({ allowRequests: false }) },
    relationsSwitch: { get: () => ({ enabled: true }), subscribe: () => () => {} },
    moodSwitch: { get: () => ({ enabled: true }), subscribe: () => () => {} },
  };
  await expect(
    createConfiguredBootstrap(
      {} as never,
      {
        bound,
        menuHost: { name: () => "Rin" },
        settings,
        activeHours: { dnd: { get: () => ({ enabled: false }), subscribe: () => () => {} } },
        surfaces: {
          setAsks: () => {},
          setSkills: () => {},
          askChipSlot: document.createElement("div"),
        },
        conversation: {
          relationsStore: { current: () => ({}), subscribe: () => () => {} },
          moodStore: { read: () => null, set: () => ({}), clear: () => {} },
          togetherStore: { read: () => null },
        },
        vrm: { vrmSelection: {} },
        speaker: { speakerSelection: {} },
        onRelationPreview: () => () => {},
        // Threads belong to the main character; the wiring hands the client to main's window only.
        threads: tauri && !bound ? { threads: () => [] } : null,
        isDisposed: () => false,
      } as never,
    ),
  ).rejects.toThrow("stop after tool composition");
  const tools = vi.mocked(wireTurnCore).mock.calls[0]?.[2].windowTools ?? [];
  expect(tools.map((tool) => tool.name)).toEqual(names);
});
