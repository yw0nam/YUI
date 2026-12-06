// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { AvatarExecutor } from "../../io/bridge/inbox/avatar-executor";
import type { ClientTool } from "../../io/chat/tools/client-tools";
import { stubYuiRunPorts } from "../../io/chat/tools/run/yui-run-test-ports";
import { noopScreenCapturer } from "../../io/window/capture/screen-source-provider";
import type { ScreenMonitor } from "../../io/window/geometry/screen-geometry";
import { createRelationsStore } from "../../settings/relations/relations-store";
import { createPetWindowTools } from "./pet-window-tools";

vi.mock("../../tauri-env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../tauri-env")>()),
  isTauri: () => true,
}));

afterEach(() => vi.useRealTimers());

const MONITOR: ScreenMonitor = {
  position: { x: 0, y: 0 },
  size: { width: 1000, height: 1000 },
  workArea: { position: { x: 0, y: 0 }, size: { width: 1000, height: 1000 } },
  scaleFactor: 1,
};

function build(capturer = noopScreenCapturer) {
  return createPetWindowTools({
    bound: false,
    getExecutor: () => null,
    screen: {
      allowRequests: () => true,
      getWindow: () => null,
      listMonitors: async () => [],
      pointsAreLogical: true,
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
    waiting: () => [],
    requestPlugin: vi.fn(),
    run: stubYuiRunPorts(),
  });
}

const toolNamed = (tools: ClientTool[], name: string): ClientTool =>
  tools.find((tool) => tool.name === name)!;

async function scriptResult(tools: ClientTool[], code: string): Promise<unknown> {
  const run = await toolNamed(tools, "yui_run").execute({ code });
  return JSON.parse(run as string).result;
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
        outerPosition: async () => ({ x: 0, y: 0 }),
        outerSize: async () => ({ width: 100, height: 100 }),
        scaleFactor: async () => 1,
      }),
      listMonitors: async () => [MONITOR],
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
    images: ["data:image/png;base64,shot"],
  });
  expect(await scriptResult(petTools.tools, "return await yui.waiting.list()")).toEqual([
    'w1 schedule "Lunch" 09:00 local, 180min',
  ]);
});
