// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { createConfiguredBootstrap } from "./bootstrap-configured";
import type { wireTurnCore as WireTurnCore } from "./turn/turn-core";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => 0) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

const wireTurnCore = vi.fn<typeof WireTurnCore>();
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
      "show_artifact",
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
      "show_artifact",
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
    ttsSettings: { get: () => ({ enabled: true }), subscribe: () => () => {} },
    basePaceSettings: { get: () => ({ pace: "normal" as const }), subscribe: () => () => {} },
    screenshotSettings: { get: () => ({ allowRequests: false }) },
    relationsSwitch: { get: () => ({ enabled: true }), subscribe: () => () => {} },
    moodSwitch: { get: () => ({ enabled: true }), subscribe: () => () => {} },
    playfulReactionsSettings: { get: () => ({ enabled: true }), subscribe: () => () => {} },
    mouthTapeSettings: { get: () => ({ enabled: true }) },
    excludedAppsSettings: { includes: () => false },
    userMotions: { current: () => ({ clips: [] }), subscribe: () => () => {} },
    motionSettings: {
      current: () => ({
        clipOverrides: {},
        addedVariants: {},
        disabledVariants: {},
        agentDisabled: [],
      }),
      subscribe: () => () => {},
    },
  };
  await expect(
    createConfiguredBootstrap(
      {} as never,
      {
        bound,
        menuHost: { boundId: bound ? "p1" : null, name: () => "Rin" },
        clickThroughSettings: {
          get: () => ({ enabled: false }),
          subscribe: () => () => {},
          setEnabled: () => {},
        },
        config: { get: () => ({ motions: {} }), subscribe: () => () => {} },
        renderer: {
          setIdleVariants: () => {},
          setMotionRegistry: () => {},
          playMotion: () => null,
          onHeldPill: () => () => {},
        },
        settings,
        activeHours: { dnd: { get: () => ({ enabled: false }), subscribe: () => () => {} } },
        surfaces: {
          setAsks: () => {},
          setSkills: () => {},
          onStop: () => {},
          onLineChange: () => () => {},
          askChipSlot: document.createElement("div"),
        },
        conversation: {
          relationsStore: { current: () => ({}), subscribe: () => () => {} },
          moodStore: { read: () => null, set: () => ({}), clear: () => {} },
          togetherStore: { read: () => null },
        },
        vrm: {
          vrmSelection: {
            list: () => [],
            getActiveId: () => "",
            subscribe: () => () => {},
          },
        },
        speaker: {
          speakerSelection: {
            list: () => [],
            getActiveId: () => "",
            subscribe: () => () => {},
          },
        },
        onRelationPreview: () => () => {},
        onMotionPreview: () => () => {},
        onSessionReset: () => () => {},
        // Threads belong to the main character; the wiring hands the client to main's window only.
        threads: tauri && !bound ? { threads: () => [] } : null,
        bootstrapCollaborators: { wireTurnCore },
        isDisposed: () => false,
      } as never,
    ),
  ).rejects.toThrow("stop after tool composition");
  const tools = vi.mocked(wireTurnCore).mock.calls[0]?.[2].windowTools ?? [];
  expect(tools.map((tool) => tool.name)).toEqual(names);
  expect(vi.mocked(wireTurnCore).mock.calls[0]?.[2].contextProviders.reader).toBeDefined();
});
