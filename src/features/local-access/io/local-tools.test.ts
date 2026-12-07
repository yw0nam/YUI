/**
 * The five builtin local tools: their schemas, every call's arguments to the Rust client, the one
 * Ask a missing grant raises, and the results the backend reads back.
 */

import { describe, expect, it, type Mock, vi } from "vitest";
import type {
  DroppedInspectItem,
  LocalAccessGrantRow,
  LocalOpResponse,
  RequestLocalAccess,
} from "../../../contract/local-access";
import { type ClientTool, TURN_STOPPED } from "../../../io/chat/tools/client-tools";
import type { LocalAccessClient } from "./local-access-client";
import { createLocalAccessTools } from "./local-tools";

function fakeClient(overrides: Partial<LocalAccessClient> = {}): LocalAccessClient {
  const ok = async (): Promise<LocalOpResponse> => ({ status: "ok", text: "ok" });
  return {
    takeDropped: vi.fn(async (): Promise<DroppedInspectItem[]> => []),
    grantDropped: vi.fn(async () => []),
    grantFolder: vi.fn(async () => {}),
    grantExec: vi.fn(async () => {}),
    list: vi.fn(async (): Promise<LocalAccessGrantRow[]> => []),
    takeBack: vi.fn(async () => {}),
    takeBackAll: vi.fn(async () => {}),
    clearPreset: vi.fn(async () => {}),
    readFile: vi.fn(ok),
    writeFile: vi.fn(ok),
    editFile: vi.fn(ok),
    searchFiles: vi.fn(ok),
    exec: vi.fn(ok),
    cancelExec: vi.fn(async () => {}),
    onSnapshot: vi.fn(() => () => {}),
    ...overrides,
  };
}

function setup(
  options: {
    client?: LocalAccessClient;
    presetId?: () => string;
    requestAccess?: RequestLocalAccess;
    onOsPermissionDenied?: (path: string) => void;
  } = {},
) {
  const client = options.client ?? fakeClient();
  const requestAccess =
    options.requestAccess ?? vi.fn<RequestLocalAccess>(async () => ({ allow: true }));
  const onOsPermissionDenied = options.onOsPermissionDenied ?? vi.fn<(path: string) => void>();
  const tools = createLocalAccessTools({
    client,
    presetId: options.presetId ?? (() => "p1"),
    requestAccess,
    onOsPermissionDenied,
  });
  const tool = (name: string): ClientTool => {
    const found = tools.find((candidate) => candidate.name === name);
    expect(found).toBeDefined();
    return found as ClientTool;
  };
  return { client, requestAccess, onOsPermissionDenied, tools, tool };
}

const CHANGED = {
  status: "needs_grant",
  kind: "folder_write",
  folder_path: "/docs",
  display_path: "~/docs",
  request_token: "req-1",
} satisfies LocalOpResponse;

describe("createLocalAccessTools", () => {
  it("returns the five builtin tools in order", () => {
    const { tools } = setup();

    expect(tools.map((tool) => tool.name)).toEqual([
      "yui_read_file",
      "yui_write_file",
      "yui_edit_file",
      "yui_search_files",
      "yui_exec",
    ]);
  });

  it.each([
    [
      "yui_read_file",
      70_000,
      ["path"],
      { path: { type: "string" }, offset: { type: "integer" }, limit: { type: "integer" } },
    ],
    [
      "yui_write_file",
      70_000,
      ["path", "content"],
      { path: { type: "string" }, content: { type: "string" } },
    ],
    [
      "yui_edit_file",
      70_000,
      ["path", "old_string", "new_string"],
      {
        path: { type: "string" },
        old_string: { type: "string" },
        new_string: { type: "string" },
      },
    ],
    [
      "yui_search_files",
      70_000,
      ["path", "query"],
      { path: { type: "string" }, query: { type: "string" }, regex: { type: "boolean" } },
    ],
    [
      "yui_exec",
      130_000,
      ["command", "cwd"],
      { command: { type: "string" }, cwd: { type: "string" }, timeout_ms: { type: "integer" } },
    ],
  ] as const)("%s declares its schema", (name, waitMs, required, properties) => {
    const { tool } = setup();
    const definition = tool(name).definition.function;

    expect(definition.name).toBe(name);
    expect(definition.parameters).toMatchObject({ type: "object", additionalProperties: false });
    expect(definition.parameters.required).toEqual(required);
    for (const [key, shape] of Object.entries(properties)) {
      expect(definition.parameters.properties[key]).toMatchObject(shape);
    }
    expect(definition.parameters.properties.why).toMatchObject({ type: "string" });
    expect(Object.keys(definition.parameters.properties).sort()).toEqual(
      [...Object.keys(properties), "why"].sort(),
    );
    expect(tool(name).waitMs).toBe(waitMs);
  });

  it.each([
    ["yui_read_file", { path: "/a", offset: 2, limit: 5 }, "readFile", ["p1", "/a", 2, 5]],
    ["yui_write_file", { path: "/a", content: "hi" }, "writeFile", ["p1", "/a", "hi"]],
    [
      "yui_edit_file",
      { path: "/a", old_string: "old", new_string: "new" },
      "editFile",
      ["p1", "/a", "old", "new"],
    ],
    [
      "yui_search_files",
      { path: "/a", query: "needle", regex: true },
      "searchFiles",
      ["p1", "/a", "needle", true],
    ],
    [
      "yui_exec",
      { command: "ls", cwd: "/tmp", timeout_ms: 5_000 },
      "exec",
      ["p1", expect.any(String), "ls", "/tmp", 5_000],
    ],
  ] as const)("%s forwards its arguments", async (name, args, method, expected) => {
    const { tool, client } = setup();

    await tool(name).execute(args);

    expect(client[method] as unknown as Mock).toHaveBeenCalledWith(...expected);
  });

  it("reads the active preset on every call", async () => {
    let preset = "p1";
    const { tool, client } = setup({ presetId: () => preset });
    const read = tool("yui_read_file");

    await read.execute({ path: "/a" });
    preset = "p2";
    await read.execute({ path: "/b" });

    expect(vi.mocked(client.readFile).mock.calls.map(([presetId]) => presetId)).toEqual([
      "p1",
      "p2",
    ]);
  });

  it("asks at the folder, grants read, and retries once", async () => {
    const client = fakeClient();
    vi.mocked(client.readFile)
      .mockResolvedValueOnce({
        status: "needs_grant",
        kind: "folder_read",
        folder_path: "/docs",
        display_path: "~/docs",
        request_token: "req-read-1",
      })
      .mockResolvedValueOnce({ status: "ok", text: "file body" });
    const { tool, requestAccess } = setup({ client });

    const result = await tool("yui_read_file").execute({ path: "/docs/a", why: "read the note" });

    expect(result).toBe("file body");
    expect(requestAccess).toHaveBeenCalledExactlyOnceWith({
      kind: "folder_read",
      folder_path: "/docs",
      why: "read the note",
    });
    expect(client.grantFolder).toHaveBeenCalledExactlyOnceWith("req-read-1");
    expect(client.readFile).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["yui_write_file", "writeFile", { path: "/docs/a", content: "x" }, "read_write"],
    [
      "yui_edit_file",
      "editFile",
      { path: "/docs/a", old_string: "a", new_string: "b" },
      "read_write",
    ],
    ["yui_search_files", "searchFiles", { path: "/docs", query: "q" }, "read"],
  ] as const)("%s grants the write or read scope and retries once", async (name, method, args, scope) => {
    const client = fakeClient();
    const needs = { ...CHANGED, kind: scope === "read" ? "folder_read" : "folder_write" };
    (client[method] as unknown as Mock)
      .mockResolvedValueOnce(needs)
      .mockResolvedValueOnce({ status: "ok", text: "done" });
    const { tool } = setup({ client });

    await expect(tool(name).execute(args)).resolves.toBe("done");

    expect(client.grantFolder).toHaveBeenCalledExactlyOnceWith("req-1");
    expect(client[method] as unknown as Mock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a denial", { allow: false }, "denied"],
    ["a denial with a note", { allow: false, note: "not now" }, "denied: not now"],
    ["expiry", "no answer", "no answer"],
  ] as const)("answers %s", async (_label, decision, expected) => {
    const client = fakeClient();
    vi.mocked(client.readFile).mockResolvedValueOnce({
      status: "needs_grant",
      kind: "folder_read",
      folder_path: "/docs",
      display_path: "~/docs",
      request_token: "req-deny-1",
    });
    const requestAccess = vi.fn<RequestLocalAccess>(async () => decision);
    const { tool } = setup({ client, requestAccess });

    await expect(tool("yui_read_file").execute({ path: "/docs/a" })).resolves.toBe(expected);

    expect(client.grantFolder).not.toHaveBeenCalled();
    expect(client.readFile).toHaveBeenCalledTimes(1);
  });

  it("returns an image read as text and images", async () => {
    const client = fakeClient();
    vi.mocked(client.readFile).mockResolvedValueOnce({
      status: "ok",
      text: "a screenshot of a cat",
      images: ["data:image/png;base64,AAAA"],
    });
    const { tool } = setup({ client });

    const result = await tool("yui_read_file").execute({ path: "/cat.png" });

    expect(result).toEqual({
      text: "a screenshot of a cat",
      images: ["data:image/png;base64,AAAA"],
    });
  });

  it("tells the client about an OS-denied folder and reports it", async () => {
    const client = fakeClient();
    vi.mocked(client.readFile).mockResolvedValueOnce({
      status: "os_permission_denied",
      path: "/Users/me/Desktop/secret",
      message: "Operation not permitted",
    });
    const onOsPermissionDenied = vi.fn<(path: string) => void>();
    const { tool } = setup({ client, onOsPermissionDenied });

    const result = await tool("yui_read_file").execute({ path: "/Users/me/Desktop/secret/a" });

    expect(result).toBe("error: OS denied access to /Users/me/Desktop/secret");
    expect(onOsPermissionDenied).toHaveBeenCalledExactlyOnceWith("/Users/me/Desktop/secret");
  });

  it("reports any other failure as an error", async () => {
    const client = fakeClient();
    vi.mocked(client.writeFile).mockResolvedValueOnce({
      status: "error",
      message: "parent directory does not exist",
    });
    const { tool } = setup({ client });

    await expect(
      tool("yui_write_file").execute({ path: "/missing/a", content: "x" }),
    ).resolves.toBe("error: parent directory does not exist");
  });

  it("asks for commands, grants them, and retries once", async () => {
    const client = fakeClient();
    vi.mocked(client.exec)
      .mockResolvedValueOnce({
        status: "needs_grant",
        kind: "exec",
        folder_path: "/work",
        display_path: "~/work",
        request_token: "",
      })
      .mockResolvedValueOnce({
        status: "ok",
        text: '{"exit_code":0,"timed_out":false,"stdout":"ok","stderr":"","truncated":false}',
      });
    const { tool, requestAccess } = setup({ client });

    await expect(
      tool("yui_exec").execute({ command: "pnpm test", cwd: "/work", why: "check it" }),
    ).resolves.toBe(
      '{"exit_code":0,"timed_out":false,"stdout":"ok","stderr":"","truncated":false}',
    );

    expect(requestAccess).toHaveBeenCalledExactlyOnceWith({
      kind: "exec",
      folder_path: "/work",
      command: "pnpm test",
      why: "check it",
    });
    expect(client.grantExec).toHaveBeenCalledExactlyOnceWith("p1");
    expect(client.exec).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a non-zero exit", { exit_code: 1, timed_out: false }, true],
    ["a timeout", { exit_code: null, timed_out: true }, true],
    ["a clean exit", { exit_code: 0, timed_out: false }, false],
  ] as const)("marks %s as failed only when it failed", async (_label, output, failed) => {
    const client = fakeClient();
    const text = JSON.stringify(output);
    vi.mocked(client.exec).mockResolvedValueOnce({ status: "ok", text });
    const { tool } = setup({ client });
    const exec = tool("yui_exec");

    const result = await exec.execute({ command: "true", cwd: "/tmp" });

    expect(result).toBe(text);
    expect(exec.failed?.(String(result))).toBe(failed);
  });

  it("cancels the Rust command when the turn stops", async () => {
    const client = fakeClient();
    let finish!: (response: LocalOpResponse) => void;
    vi.mocked(client.exec).mockReturnValueOnce(
      new Promise<LocalOpResponse>((resolve) => {
        finish = resolve;
      }),
    );
    const { tool } = setup({ client });
    const controller = new AbortController();

    const pending = tool("yui_exec").execute(
      { command: "sleep 1", cwd: "/tmp" },
      controller.signal,
    );
    await Promise.resolve();
    const callId = vi.mocked(client.exec).mock.calls[0]![1];
    controller.abort();

    expect(client.cancelExec).toHaveBeenCalledExactlyOnceWith(callId);
    finish({
      status: "ok",
      text: '{"exit_code":null,"timed_out":true,"stdout":"","stderr":"","truncated":false}',
    });
    await expect(pending).resolves.toBe(TURN_STOPPED);
  });
});
