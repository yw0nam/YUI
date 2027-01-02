// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { createConfiguredBootstrap } from "./bootstrap-configured";
import type { wireTurnCore as WireTurnCore } from "./turn/turn-core";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(async (_command: string) => 0 as unknown),
  listen: vi.fn(async (_event: string, _handler: (e: { payload: unknown }) => void) => () => {}),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listen }));

const wireTurnCore = vi.fn<typeof WireTurnCore>();
afterEach(() => vi.unstubAllGlobals());

const OFF_NOTICING = {
  enabled: false,
  paused: false,
  sendConversation: false,
  provider: "google" as const,
  address: { google: "", alibaba: "" },
  accepted: { google: false, alibaba: false },
};

function settingsStub(over: Record<string, unknown> = {}) {
  return {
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
    noticingSettings: { get: () => OFF_NOTICING, subscribe: () => () => {} },
    decisionHealthSettings: { get: () => ({ kind: "ok" as const }) },
    ...over,
  };
}

function phase1For(tauri: boolean, bound: boolean, over: Record<string, unknown> = {}) {
  return {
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
    settings: settingsStub(),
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
    ...over,
  };
}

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
  [false, false, ["rate_relation", "set_mood", "address_character"]],
])("a pet window (tauri: %s, bound: %s) declares %j", async (tauri, bound, names) => {
  vi.stubGlobal("__TAURI_INTERNALS__", tauri ? {} : undefined);
  vi.mocked(wireTurnCore).mockImplementation(async () => {
    throw Error("stop after tool composition");
  });
  await expect(
    createConfiguredBootstrap({} as never, phase1For(tauri, bound) as never),
  ).rejects.toThrow("stop after tool composition");
  const tools = vi.mocked(wireTurnCore).mock.calls[0]?.[2].windowTools ?? [];
  expect(tools.map((tool) => tool.name)).toEqual(names);
  expect(vi.mocked(wireTurnCore).mock.calls[0]?.[2].contextProviders.reader).toEqual({
    core: expect.any(Function),
    read: expect.any(Function),
  });
});

it("sends the tools again when a plugin or the noticing settings change", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  mocks.invoke.mockImplementation(async (command: string) =>
    command === "plugin_host_snapshot" ? { revision: 1, plugins: [] } : 0,
  );
  let onPlugin: ((e: { payload: unknown }) => void) | undefined;
  mocks.listen.mockImplementation(
    async (event: string, handler: (e: { payload: unknown }) => void) => {
      if (event === "plugin-host-snapshot") onPlugin = handler;
      return () => {};
    },
  );
  let stopWire = (_reason: unknown) => {};
  vi.mocked(wireTurnCore).mockImplementation(
    () => new Promise((_resolve, reject) => (stopWire = reject)),
  );
  let onNoticing: (() => void) | undefined;
  const sendTools = vi.fn();
  const settings = settingsStub({
    noticingSettings: {
      get: () => OFF_NOTICING,
      subscribe: (listener: () => void) => {
        onNoticing = listener;
        return () => {};
      },
    },
  });
  const pending = createConfiguredBootstrap(
    {} as never,
    phase1For(true, false, {
      settings,
      webSocketClient: { sendTools },
    }) as never,
  ).catch((error: unknown) => error);

  try {
    await vi.waitFor(() => expect(onPlugin).toBeTypeOf("function"));
    expect(onNoticing).toBeTypeOf("function");
    await vi.waitFor(() => expect(sendTools).toHaveBeenCalledTimes(1));
    sendTools.mockClear();

    onPlugin!({ payload: { revision: 2, plugins: [] } });
    expect(sendTools).toHaveBeenCalledTimes(1);
    sendTools.mockClear();

    onNoticing!();
    expect(sendTools).toHaveBeenCalledTimes(1);
  } finally {
    stopWire(Error("stop after tool composition"));
    await pending;
  }
});
