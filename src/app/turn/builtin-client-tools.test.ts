import { describe, expect, it, vi } from "vitest";
import builtinNames from "../../contract/builtin-client-tools.json";
import { createShowArtifactTool } from "../../features/artifacts";
import { createGenerateExpressTool } from "../../io/chat/tools/express";
import { helpText } from "../../io/chat/tools/run/help";
import { stubYuiRunPorts } from "../../io/chat/tools/run/yui-run-test-ports";
import { noopScreenCapturer } from "../../io/window/capture/screen-source-provider";
import { createLettersStore } from "../../settings/letters/letters-store";
import { createMoodStore } from "../../settings/mood/mood-store";
import { createRelationsStore } from "../../settings/relations/relations-store";
import { createPetWindowTools } from "./pet-window-tools";

vi.mock("../../tauri-env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../tauri-env")>()),
  isTauri: () => true,
}));

function windowTools(bound = false, relationsEnabled = false) {
  const petTools = createPetWindowTools({
    bound,
    footprint: async () => null,
    floorTolerancePx: () => 24,
    screen: {
      allowRequests: () => false,
      capturer: noopScreenCapturer,
    },
    relations: createRelationsStore(),
    relationsEnabled: () => relationsEnabled,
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
    run: {
      ...stubYuiRunPorts(),
      help: (declarations) => helpText((key) => key, [], declarations),
    },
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
  return petTools.tools;
}

describe("builtin-client-tools.json", () => {
  it("lists every client tool a main pet window declares under Tauri", () => {
    const tools = windowTools();
    const express = createGenerateExpressTool(() => ({
      emotionIds: [],
      motionIds: [],
      motionHold: null,
      voice: null,
    }));

    expect([...tools, express].map((tool) => tool.name).sort()).toEqual(builtinNames);
  });

  it.each([true, false])("keeps the declared names across Relations state %s", (enabled) => {
    expect(windowTools(false, enabled).map((tool) => tool.name)).toEqual([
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
    ]);
    expect(windowTools(true, enabled).map((tool) => tool.name)).toEqual([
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
    ]);
  });

  // Hermes lists a deferred tool by its description's first sentence, cut at 80 characters.
  it("opens every window tool's description with a sentence of at most 80 characters", () => {
    const tooLong = windowTools()
      .map((tool) => tool.definition.function)
      .filter(({ description }) => (description.split(/(?<=[.!?])\s/)[0] ?? "").length > 80)
      .map(({ name }) => name);
    expect(tooLong).toEqual([]);
  });

  it("names every client tool's panel", () => {
    const express = createGenerateExpressTool(() => ({
      emotionIds: [],
      motionIds: [],
      motionHold: null,
      voice: null,
    }));
    const panels = new Map(
      [...windowTools(false), ...windowTools(true), express].map((tool) => [tool.name, tool.panel]),
    );

    expect(Object.fromEntries(panels)).toEqual({
      generate_express: "none",
      rate_relation: "none",
      set_mood: "none",
      address_character: "none",
      body_action: "none",
      yui_look_screen: "none",
      show_artifact: "none",
      yui_run: undefined,
      yui_read_file: "files",
      yui_search_files: "files",
      yui_write_file: "files",
      yui_edit_file: "files",
      yui_exec: "terminal",
    });
  });

  it("gives the main window the look and threads blocks in help() and a bound window neither", async () => {
    const helpOf = async (bound: boolean) => {
      const yuiRun = windowTools(bound).find((tool) => tool.name === "yui_run")!;
      const run = await yuiRun.execute({ code: "return await help()" });
      return JSON.parse(run as string).result as string;
    };
    const main = await helpOf(false);
    expect(main).toContain("perch_targets()");
    expect(main).toContain("search(query: string)");
    const bound = await helpOf(true);
    expect(bound).not.toContain("perch_targets()");
    expect(bound).not.toContain("search(query: string)");
    expect(bound).toContain("  terminal: {");
  });
});
