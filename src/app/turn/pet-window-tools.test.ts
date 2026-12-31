// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { createShowArtifactTool } from "../../features/artifacts";
import type { AvatarExecutor } from "../../io/bridge/inbox/avatar-executor";
import type { ClientTool } from "../../io/chat/tools/client-tools";
import { stubYuiRunPorts } from "../../io/chat/tools/run/yui-run-test-ports";
import { noopScreenCapturer } from "../../io/window/capture/screen-source-provider";
import { createLettersStore } from "../../settings/letters/letters-store";
import { createMoodStore } from "../../settings/mood/mood-store";
import { createRelationsStore } from "../../settings/relations/relations-store";
import { createPetWindowTools } from "./pet-window-tools";

const env = vi.hoisted(() => ({ tauri: true }));

vi.mock("../../tauri-env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../tauri-env")>()),
  isTauri: () => env.tauri,
}));

vi.mock("@tauri-apps/api/window", () => ({
  availableMonitors: vi.fn(async () => [
    {
      name: "",
      scaleFactor: 1,
      position: { x: 0, y: 0 },
      size: { width: 1000, height: 1000 },
      workArea: { position: { x: 0, y: 0 }, size: { width: 1000, height: 1000 } },
    },
  ]),
  getCurrentWindow: vi.fn(),
  primaryMonitor: vi.fn(),
  cursorPosition: vi.fn(),
}));

afterEach(() => {
  env.tauri = true;
  vi.useRealTimers();
});

function build(
  capturer = noopScreenCapturer,
  { bound = false, allowRequests = (): boolean => true, run = stubYuiRunPorts() } = {},
) {
  return createPetWindowTools({
    bound,
    footprint: async () => null,
    floorTolerancePx: () => 24,
    screen: {
      allowRequests,
      capturer,
    },
    relations: createRelationsStore(),
    relationsEnabled: () => true,
    mood: createMoodStore(),
    letters: createLettersStore(),
    moodEnabled: () => true,
    targets: () => [],
    recordAddressed: vi.fn(),
    mcpHost: {
      snapshot: () => null,
      call: vi.fn(),
      cancel: vi.fn(),
      skill: vi.fn(),
      subscribe: vi.fn(),
      readSnapshot: vi.fn(),
      agentPreview: vi.fn(),
      agentToken: vi.fn(),
      agentPut: vi.fn(),
      agentRemove: vi.fn(),
    },
    threads: { threads: () => [] },
    activity: null,
    noticing: () => ({ enabled: false }),
    requestPlugin: vi.fn(),
    run,
    localAccess: {
      client: {
        readFile: vi.fn(async () => ({ status: "ok" as const, text: "" })),
        searchFiles: vi.fn(async () => ({ status: "ok" as const, text: "No matches." })),
        writeFile: vi.fn(async () => ({ status: "ok" as const, text: "wrote 0 bytes to /tmp/a" })),
        editFile: vi.fn(async () => ({ status: "ok" as const, text: "edited /tmp/a" })),
        exec: vi.fn(async () => ({ status: "ok" as const, text: "{}" })),
        cancelExec: vi.fn(async () => {}),
        wait: vi.fn(async () => ({ outcome: "allowed" as const })),
        cancel: vi.fn(async () => {}),
      },
      asks: { put: vi.fn(), remove: vi.fn() },
      characterName: () => "Yui",
      onOsPermissionDenied: vi.fn(),
      onAccessTimedOut: vi.fn(),
      onExecEnded: vi.fn(),
    },
    artifactTool: createShowArtifactTool({
      show: vi.fn(async () => ({ id: "a1", updated: false })),
      openOffered: vi.fn(async () => ({ id: "a1", updated: false })),
      offer: vi.fn(() => ({ id: "o1" })),
      refusal: vi.fn(() => null),
    }),
  });
}

const toolNamed = (tools: ClientTool[], name: string): ClientTool =>
  tools.find((tool) => tool.name === name)!;

async function scriptResult(tools: ClientTool[], code: string): Promise<unknown> {
  const run = await toolNamed(tools, "yui_run").execute({ code });
  const text = typeof run === "string" ? run : run.text;
  return JSON.parse(text).result;
}

it("reads the body, screen and waiting rows only once attached", async () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 6, 12, 0) });
  const petTools = build({
    captureAt: async () => ({ ok: true, data_url: "data:image/png;base64,shot" }),
    capture: async () => ({ ok: false, reason: "unsupported_platform" }),
  });

  expect(await toolNamed(petTools.tools, "body_action").execute({ action: "stand" })).toBe(
    "unsupported",
  );
  expect(await toolNamed(petTools.tools, "yui_look_screen")?.execute({})).toBe(
    "error: unsupported",
  );
  expect(await scriptResult(petTools.tools, "return typeof yui.look['screen']")).toBe("undefined");
  expect(await scriptResult(petTools.tools, "return await yui.waiting.list()")).toEqual([]);

  const command = vi.fn(async () => ({ ok: true }));
  petTools.setLocomotion({
    getAvatarExecutor: () => ({ command }) as unknown as AvatarExecutor,
    frame: {
      frameWindow: () => ({
        frame: async () => ({ x: 0, y: 0, width: 100, height: 100 }),
      }),
      listMonitors: async () => [
        {
          bounds: { x: 0, y: 0, width: 1000, height: 1000 },
          workArea: { x: 0, y: 0, width: 1000, height: 1000 },
          scaleFactor: 1,
        },
      ],
    },
  });
  petTools.setWaiting(() => [
    {
      id: "w1",
      kind: "schedule",
      label: "Lunch",
      at: new Date(2026, 11, 6, 9, 0).getTime(),
      detail: { note: "detail" },
    },
  ]);

  expect(await toolNamed(petTools.tools, "body_action").execute({ action: "stand" })).toBe("ok");
  expect(command).toHaveBeenCalledExactlyOnceWith({ action: "stand" });
  expect(await toolNamed(petTools.tools, "yui_look_screen")?.execute({})).toEqual({
    text: "screenshot of display 0",
    images: ["data:image/png;base64,shot"],
  });
  expect(await scriptResult(petTools.tools, "return typeof yui.look['screen']")).toBe("undefined");
  expect(await scriptResult(petTools.tools, "return await yui.waiting.list()")).toEqual([
    'w1 schedule "Lunch" 09:00 local, 180min',
  ]);
});

it("declares yui_look_screen in main and bound Tauri pet windows but not in browser windows", () => {
  const names = (bound: boolean) =>
    build(noopScreenCapturer, { bound }).tools.map((tool) => tool.name);

  expect(names(false)).toContain("yui_look_screen");
  expect(names(true)).toContain("yui_look_screen");
  env.tauri = false;
  expect(build().tools.map((tool) => tool.name)).not.toContain("yui_look_screen");
});

it("declares the local tools in main and bound Tauri windows and runs a write through the window's client", async () => {
  const writeFile = vi.fn(async () => ({
    status: "ok" as const,
    text: "wrote 2 bytes to /tmp/a.txt",
  }));
  const make = (bound: boolean) =>
    createPetWindowTools({
      bound,
      footprint: async () => null,
      floorTolerancePx: () => 24,
      screen: { allowRequests: () => true, capturer: noopScreenCapturer },
      relations: createRelationsStore(),
      relationsEnabled: () => true,
      mood: createMoodStore(),
      letters: createLettersStore(),
      moodEnabled: () => true,
      targets: () => [],
      recordAddressed: vi.fn(),
      mcpHost: {
        snapshot: () => null,
        call: vi.fn(),
        cancel: vi.fn(),
        skill: vi.fn(),
        subscribe: vi.fn(),
        readSnapshot: vi.fn(),
        agentPreview: vi.fn(),
        agentToken: vi.fn(),
        agentPut: vi.fn(),
        agentRemove: vi.fn(),
      },
      threads: bound ? null : { threads: () => [] },
      activity: null,
      noticing: () => ({ enabled: false }),
      requestPlugin: vi.fn(),
      run: stubYuiRunPorts(),
      localAccess: {
        client: {
          readFile: vi.fn(async () => ({ status: "ok" as const, text: "1\thi" })),
          searchFiles: vi.fn(async () => ({ status: "ok" as const, text: "No matches." })),
          writeFile,
          editFile: vi.fn(async () => ({ status: "ok" as const, text: "edited /tmp/a.txt" })),
          exec: vi.fn(async () => ({ status: "ok" as const, text: "{}" })),
          cancelExec: vi.fn(async () => {}),
          wait: vi.fn(async () => ({ outcome: "allowed" as const })),
          cancel: vi.fn(async () => {}),
        },
        asks: { put: vi.fn(), remove: vi.fn() },
        characterName: () => "Mio",
        onOsPermissionDenied: vi.fn(),
        onAccessTimedOut: vi.fn(),
        onExecEnded: vi.fn(),
      },
      artifactTool: createShowArtifactTool({
        show: vi.fn(async () => ({ id: "a1", updated: false })),
        openOffered: vi.fn(async () => ({ id: "a1", updated: false })),
        offer: vi.fn(() => ({ id: "o1" })),
        refusal: vi.fn(() => null),
      }),
    });

  const mainNames = make(false).tools.map((t) => t.name);
  const boundTools = make(true).tools;
  const boundNames = boundTools.map((t) => t.name);

  for (const names of [mainNames, boundNames]) {
    expect(names).toContain("show_artifact");
    expect(names).toContain("yui_read_file");
    expect(names).toContain("yui_search_files");
    expect(names).toContain("yui_write_file");
    expect(names).toContain("yui_edit_file");
    expect(names).toContain("yui_exec");
  }

  const writeTool = boundTools.find((t) => t.name === "yui_write_file")!;
  expect(await writeTool.execute({ path: "/tmp/a.txt", content: "hi" })).toBe(
    "wrote 2 bytes to /tmp/a.txt",
  );
  expect(writeFile).toHaveBeenCalledExactlyOnceWith("/tmp/a.txt", "hi", undefined);
});

it("raises the Settings request for screen requests when yui_look_screen finds them off", async () => {
  const write = vi.fn(async () => ({ "privacy.screen_requests": "denied: later" as const }));
  const run = { ...stubYuiRunPorts(), settings: { read: () => ({}), write } };
  const { tools } = build(noopScreenCapturer, { allowRequests: () => false, run });

  expect(await toolNamed(tools, "yui_look_screen").execute({ why: "to help" })).toBe(
    "denied: later",
  );
  expect(write.mock.calls).toEqual([
    [{ privacy: { screen_requests: true } }, "to help", expect.any(AbortSignal)],
  ]);
});
