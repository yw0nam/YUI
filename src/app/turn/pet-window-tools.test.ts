// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  stubLocalAccess,
  stubLocalAccessClient,
} from "../../features/local-access/io/local-access-test-helpers";
import type { AvatarExecutor } from "../../io/bridge/inbox/avatar-executor";
import type { ClientTool } from "../../io/chat/tools/client-tools";
import { stubYuiRunPorts } from "../../io/chat/tools/run/yui-run-test-ports";
import { noopScreenCapturer } from "../../io/window/capture/screen-source-provider";
import { createRelationsStore } from "../../settings/relations/relations-store";
import { createPetWindowTools } from "./pet-window-tools";

vi.mock("../../tauri-env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../tauri-env")>()),
  isTauri: () => true,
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

afterEach(() => vi.useRealTimers());

function build(capturer = noopScreenCapturer, localAccess = stubLocalAccess()) {
  return createPetWindowTools({
    bound: false,
    footprint: async () => null,
    floorTolerancePx: () => 24,
    screen: {
      allowRequests: () => true,
      capturer,
    },
    relations: createRelationsStore(),
    relationsEnabled: () => true,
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
    requestPlugin: vi.fn(),
    run: stubYuiRunPorts(),
    localAccess,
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
    captureAt: async () => ({ data_url: "data:image/png;base64,shot" }),
    capture: async () => null,
  });

  expect(await toolNamed(petTools.tools, "body_action").execute({ action: "stand" })).toBe(
    "unsupported",
  );
  expect(await scriptResult(petTools.tools, "return await yui.look.screen()")).toBe(
    "error: unsupported",
  );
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
  expect(await scriptResult(petTools.tools, "return await yui.look.screen()")).toEqual({
    text: "screenshot of display 0",
    images: [{ image: 1 }],
  });
  expect(await scriptResult(petTools.tools, "return await yui.waiting.list()")).toEqual([
    'w1 schedule "Lunch" 09:00 local, 180min',
  ]);
});

it("runs a local file read through this window's client at its preset", async () => {
  const readFile = vi.fn(async () => ({ status: "ok" as const, text: "file body" }));
  const petTools = build(noopScreenCapturer, {
    ...stubLocalAccess(),
    client: { ...stubLocalAccessClient(), readFile },
  });
  const read = petTools.tools.find((tool) => tool.name === "yui_read_file");

  expect(read?.name).toBe("yui_read_file");
  await expect(read!.execute({ path: "/notes.md" })).resolves.toBe("file body");
  expect(readFile).toHaveBeenCalledExactlyOnceWith("default", "/notes.md", undefined, undefined);
});
