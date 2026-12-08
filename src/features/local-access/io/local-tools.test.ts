/** local-tools.test.ts — the local read, write, edit and search tools through ClientTool.execute() with a fake client port. */

import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  LocalAccessOutcome,
  LocalAccessRequest,
  LocalAccessRequestFrame,
  LocalOpResponse,
} from "../../../contract";
import type { ClientTool } from "../../../io/chat/tools/client-tools";
import type { PetLocalAccessClient } from "./local-access-client";
import {
  createLocalAccessTools,
  type LocalAccessAskOwner,
  type LocalAccessAsksPort,
} from "./local-tools";

function requestFixture(over: Partial<LocalAccessRequest> = {}): LocalAccessRequest {
  return {
    id: "r1",
    preset_id: "default",
    kind: "folder_read",
    folder_path: "~/Desktop/docs",
    target_path: "~/Desktop/docs/notes.md",
    why: "Checking the launch notes.",
    deadline: 60_000,
    ...over,
  };
}

function harness({
  preset = "default",
  name = "Yui",
  readFile,
  searchFiles,
  writeFile,
  editFile,
  wait,
  cancel,
}: {
  preset?: string | (() => string);
  name?: string;
  readFile?: PetLocalAccessClient["readFile"];
  searchFiles?: PetLocalAccessClient["searchFiles"];
  writeFile?: PetLocalAccessClient["writeFile"];
  editFile?: PetLocalAccessClient["editFile"];
  wait?: PetLocalAccessClient["wait"];
  cancel?: PetLocalAccessClient["cancel"];
} = {}) {
  const readSpy = vi.fn(
    readFile ?? (async (): Promise<LocalOpResponse> => ({ status: "ok", text: "1\thello" })),
  );
  const searchSpy = vi.fn(
    searchFiles ??
      (async (): Promise<LocalOpResponse> => ({ status: "ok", text: 'F\t"notes.md"' })),
  );
  const writeSpy = vi.fn(
    writeFile ??
      (async (): Promise<LocalOpResponse> => ({
        status: "ok",
        text: "Wrote 12 bytes to /tmp/notes.md",
      })),
  );
  const editSpy = vi.fn(
    editFile ??
      (async (): Promise<LocalOpResponse> => ({ status: "ok", text: "Edited /tmp/notes.md" })),
  );
  const waitSpy = vi.fn(
    wait ?? (async (): Promise<LocalAccessOutcome> => ({ outcome: "allowed" })),
  );
  const cancelSpy = vi.fn(cancel ?? (async () => {}));

  const putCalls: Array<{ owner: LocalAccessAskOwner; frame: LocalAccessRequestFrame }> = [];
  const removeCalls: Array<{ owner: LocalAccessAskOwner; id?: string }> = [];
  const asks: LocalAccessAsksPort = {
    put(owner, frame) {
      putCalls.push({ owner, frame });
    },
    remove(owner, id) {
      removeCalls.push({ owner, id });
    },
  };
  const onOsPermissionDenied = vi.fn<(path: string) => void>();
  const onAccessTimedOut = vi.fn<() => void>();

  const tools = createLocalAccessTools({
    client: {
      readFile: readSpy,
      searchFiles: searchSpy,
      writeFile: writeSpy,
      editFile: editSpy,
      wait: waitSpy,
      cancel: cancelSpy,
    },
    presetId: typeof preset === "function" ? preset : () => preset,
    asks,
    characterName: () => name,
    onOsPermissionDenied,
    onAccessTimedOut,
  });

  const tool = (toolName: string): ClientTool => {
    const found = tools.find((item) => item.name === toolName);
    expect(found).toBeDefined();
    return found!;
  };

  return {
    tools,
    tool,
    readSpy,
    searchSpy,
    writeSpy,
    editSpy,
    waitSpy,
    cancelSpy,
    putCalls,
    removeCalls,
    onOsPermissionDenied,
    onAccessTimedOut,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createLocalAccessTools", () => {
  it("declares the local tools in order with their schemas and 70 s wait", () => {
    const { tools } = harness();
    expect(tools.map((t) => ({ name: t.name, waitMs: t.waitMs }))).toEqual([
      { name: "yui_read_file", waitMs: 70_000 },
      { name: "yui_search_files", waitMs: 70_000 },
      { name: "yui_write_file", waitMs: 70_000 },
      { name: "yui_edit_file", waitMs: 70_000 },
    ]);

    expect(tools[0]?.definition).toEqual({
      type: "function",
      function: {
        name: "yui_read_file",
        description:
          "Read a local UTF-8 text file, list a directory, or return a PNG/JPEG image. Paths are absolute.",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "absolute file or directory path" },
            offset: {
              type: "integer",
              description: "1-based first line, or first directory entry",
            },
            limit: { type: "integer", description: "most lines or directory entries to return" },
            why: {
              type: "string",
              description: "why this call is made, shown when the user is asked for access",
            },
          },
          additionalProperties: false,
          required: ["path"],
        },
      },
    });

    expect(tools[1]?.definition).toEqual({
      type: "function",
      function: {
        name: "yui_search_files",
        description:
          "Search file names and UTF-8 lines under a local folder. Literal text by default. Paths are absolute.",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "absolute directory path" },
            query: { type: "string", description: "the text or pattern to find" },
            regex: { type: "boolean", description: "treat query as a regular expression" },
            why: {
              type: "string",
              description: "why this call is made, shown when the user is asked for access",
            },
          },
          additionalProperties: false,
          required: ["path", "query"],
        },
      },
    });

    expect(tools[2]?.definition).toEqual({
      type: "function",
      function: {
        name: "yui_write_file",
        description: "Create or overwrite a local UTF-8 text file. Paths are absolute.",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "absolute file path" },
            content: { type: "string", description: "the UTF-8 text to write" },
            why: {
              type: "string",
              description: "why this call is made, shown when the user is asked for access",
            },
          },
          additionalProperties: false,
          required: ["path", "content"],
        },
      },
    });

    expect(tools[3]?.definition).toEqual({
      type: "function",
      function: {
        name: "yui_edit_file",
        description:
          "Replace one exact, unique substring in a local UTF-8 text file. Paths are absolute.",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "absolute file path" },
            old_string: { type: "string", description: "the exact text to replace" },
            new_string: { type: "string", description: "the text that replaces it" },
            why: {
              type: "string",
              description: "why this call is made, shown when the user is asked for access",
            },
          },
          additionalProperties: false,
          required: ["path", "old_string", "new_string"],
        },
      },
    });
  });

  it("forwards arguments for every local tool and reads the active preset on every call", async () => {
    let active = "default";
    const h = harness({ preset: () => active });

    const readOut = await h.tool("yui_read_file").execute({
      path: "/tmp/notes.md",
      offset: 10,
      limit: 50,
      why: "Check section 2",
    });
    active = "mio";
    const searchOut = await h.tool("yui_search_files").execute({
      path: "/tmp/docs",
      query: "TODO",
      regex: true,
      why: "Find open items",
    });
    const writeOut = await h.tool("yui_write_file").execute({
      path: "/tmp/today.md",
      content: "hello\n",
      why: "Save the note",
    });
    const editOut = await h.tool("yui_edit_file").execute({
      path: "/tmp/today.md",
      old_string: "hello",
      new_string: "hi",
      why: "Fix the greeting",
    });

    expect(readOut).toBe("1\thello");
    expect(searchOut).toBe('F\t"notes.md"');
    expect(writeOut).toBe("Wrote 12 bytes to /tmp/notes.md");
    expect(editOut).toBe("Edited /tmp/notes.md");
    expect(h.readSpy).toHaveBeenCalledExactlyOnceWith(
      "default",
      "/tmp/notes.md",
      10,
      50,
      "Check section 2",
    );
    expect(h.searchSpy).toHaveBeenCalledExactlyOnceWith(
      "mio",
      "/tmp/docs",
      "TODO",
      true,
      "Find open items",
    );
    expect(h.writeSpy).toHaveBeenCalledExactlyOnceWith(
      "mio",
      "/tmp/today.md",
      "hello\n",
      "Save the note",
    );
    expect(h.editSpy).toHaveBeenCalledExactlyOnceWith(
      "mio",
      "/tmp/today.md",
      "hello",
      "hi",
      "Fix the greeting",
    );
  });

  it.each([
    ["yui_write_file", "content", { path: "/tmp/a.md" }],
    ["yui_write_file", "content", { path: "/tmp/a.md", content: 3 }],
    ["yui_edit_file", "old_string", { path: "/tmp/a.md", new_string: "x" }],
    ["yui_edit_file", "new_string", { path: "/tmp/a.md", old_string: "x" }],
    ["yui_edit_file", "path", { old_string: "x", new_string: "y" }],
  ])("refuses %s without a string %s without invoking Rust", async (name, key, args) => {
    const h = harness();

    const out = await h.tool(name).execute(args);

    expect(out).toBe(`error: ${key} must be a string`);
    expect(h.writeSpy).not.toHaveBeenCalled();
    expect(h.editSpy).not.toHaveBeenCalled();
  });

  it("asks at the folder level for a write, retries once after Allow and returns the text", async () => {
    const req = requestFixture({ kind: "folder_write" });
    let calls = 0;
    const h = harness({
      writeFile: async () => {
        calls += 1;
        return calls === 1
          ? { status: "needs_access", request: req }
          : { status: "ok", text: "Wrote 6 bytes to ~/Desktop/docs/notes.md" };
      },
      wait: async () => ({ outcome: "allowed" }),
    });

    const out = await h.tool("yui_write_file").execute({
      path: "/Users/alice/Desktop/docs/notes.md",
      content: "hello\n",
      why: "Checking the launch notes.",
    });

    expect(out).toBe("Wrote 6 bytes to ~/Desktop/docs/notes.md");
    expect(h.writeSpy).toHaveBeenCalledTimes(2);
    expect(h.waitSpy).toHaveBeenCalledExactlyOnceWith("r1");
    expect(h.putCalls[0]?.frame.kind).toBe("folder_write");
    expect(h.removeCalls).toHaveLength(1);
  });

  it("returns denied: <note> for a denied edit and removes the frame", async () => {
    const h = harness({
      editFile: async () => ({
        status: "needs_access",
        request: requestFixture({ id: "r7", kind: "folder_write" }),
      }),
      wait: async () => ({ outcome: "denied", note: "Ask me first" }),
    });

    const out = await h.tool("yui_edit_file").execute({
      path: "/Users/alice/Desktop/docs/notes.md",
      old_string: "hello",
      new_string: "hi",
    });

    expect(out).toBe("denied: Ask me first");
    expect(h.editSpy).toHaveBeenCalledTimes(1);
    expect(h.removeCalls).toHaveLength(1);
    expect(h.removeCalls[0]?.id).toBe("r7");
  });

  it("asks through the Ask port with Rust's folder, target and why, waits for allow, removes the frame, and retries once", async () => {
    const req = requestFixture();
    let calls = 0;
    const h = harness({
      readFile: async () => {
        calls += 1;
        return calls === 1
          ? { status: "needs_access", request: req }
          : { status: "ok", text: "1\tlaunch checklist" };
      },
      wait: async () => ({ outcome: "allowed" }),
    });

    const out = await h.tool("yui_read_file").execute({
      path: "/Users/alice/Desktop/docs/notes.md",
      why: "Checking the launch notes.",
    });

    expect(out).toBe("1\tlaunch checklist");
    expect(h.readSpy).toHaveBeenCalledTimes(2);
    expect(h.waitSpy).toHaveBeenCalledExactlyOnceWith("r1");
    expect(h.putCalls).toHaveLength(1);
    expect(h.putCalls[0]?.frame).toEqual({
      type: "local_access_request",
      request_id: "r1",
      name: "Yui",
      kind: "folder_read",
      folder_path: "~/Desktop/docs",
      target_path: "~/Desktop/docs/notes.md",
      why: "Checking the launch notes.",
      expires_at: 60_000,
    });
    expect(h.putCalls[0]?.owner.answer()).toBe(false);
    expect(h.removeCalls).toEqual([{ owner: h.putCalls[0]!.owner, id: "r1" }]);
  });

  it.each([
    ["denied", { outcome: "denied" } as const],
    [
      "denied: Use the export folder instead",
      { outcome: "denied", note: "Use the export folder instead" } as const,
    ],
  ])("returns %s when the Ask outcome is %j and removes the frame", async (expected, outcome) => {
    const h = harness({
      readFile: async () => ({ status: "needs_access", request: requestFixture() }),
      wait: async () => outcome,
    });

    const out = await h
      .tool("yui_read_file")
      .execute({ path: "/Users/alice/Desktop/docs/notes.md" });

    expect(out).toBe(expected);
    expect(h.readSpy).toHaveBeenCalledTimes(1);
    expect(h.removeCalls).toHaveLength(1);
    expect(h.removeCalls[0]?.id).toBe("r1");
  });

  it("shows the expired phase, lingers 2200 ms before removing, raises the timed-out notice, and returns denied: no answer in 60 s", async () => {
    vi.useFakeTimers();
    const h = harness({
      readFile: async () => ({ status: "needs_access", request: requestFixture() }),
      wait: async () => ({ outcome: "expired" }),
    });

    const out = await h
      .tool("yui_read_file")
      .execute({ path: "/Users/alice/Desktop/docs/notes.md" });

    expect(out).toBe("denied: no answer in 60 s");
    expect(h.onAccessTimedOut).toHaveBeenCalledTimes(1);
    expect(h.putCalls).toHaveLength(2);
    expect(h.putCalls[1]?.frame).toEqual({
      type: "local_access_request",
      request_id: "r1",
      name: "Yui",
      kind: "folder_read",
      folder_path: "~/Desktop/docs",
      target_path: "~/Desktop/docs/notes.md",
      why: "Checking the launch notes.",
      phase: "expired",
    });
    expect(h.removeCalls).toHaveLength(0);

    vi.advanceTimersByTime(2_199);
    expect(h.removeCalls).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(h.removeCalls).toEqual([{ owner: h.putCalls[0]!.owner, id: "r1" }]);
  });

  it("cancels in Rust on abort during wait and returns turn stopped without invoking when pre-aborted", async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    const hPre = harness();
    const preResult = await hPre
      .tool("yui_read_file")
      .execute({ path: "/tmp/a" }, preAborted.signal);
    expect(preResult).toBe("error: turn stopped");
    expect(hPre.readSpy).not.toHaveBeenCalled();

    let releaseWait!: (outcome: LocalAccessOutcome) => void;
    const hWait = harness({
      readFile: async () => ({ status: "needs_access", request: requestFixture({ id: "r9" }) }),
      wait: () =>
        new Promise<LocalAccessOutcome>((resolve) => {
          releaseWait = resolve;
        }),
      cancel: async () => {
        releaseWait({ outcome: "stopped" });
      },
    });
    const controller = new AbortController();
    const pending = hWait.tool("yui_read_file").execute({ path: "/tmp/a" }, controller.signal);
    await vi.waitFor(() => expect(hWait.waitSpy).toHaveBeenCalledExactlyOnceWith("r9"));
    controller.abort();

    expect(await pending).toBe("error: turn stopped");
    expect(hWait.cancelSpy).toHaveBeenCalledExactlyOnceWith("r9");
    expect(hWait.removeCalls).toHaveLength(1);
    expect(hWait.removeCalls[0]?.id).toBe("r9");
  });

  it("cancels the retry request and returns error: access was not granted when the retry still needs access", async () => {
    let calls = 0;
    const h = harness({
      readFile: async () => {
        calls += 1;
        return { status: "needs_access", request: requestFixture({ id: `r${calls}` }) };
      },
      wait: async () => ({ outcome: "allowed" }),
    });

    const out = await h.tool("yui_read_file").execute({ path: "/tmp/a" });

    expect(out).toBe("error: access was not granted");
    expect(h.readSpy).toHaveBeenCalledTimes(2);
    expect(h.cancelSpy).toHaveBeenCalledExactlyOnceWith("r2");
  });

  it("returns an error response unchanged without doubling the error prefix", async () => {
    const h = harness({
      searchFiles: async () => ({ status: "error", message: "error: invalid regex" }),
    });

    const out = await h.tool("yui_search_files").execute({ path: "/tmp", query: "[" });

    expect(out).toBe("error: invalid regex");
  });

  it("returns an image read as text and images", async () => {
    const h = harness({
      readFile: async () => ({
        status: "ok",
        text: "Image (image/png, 4x4, 80 bytes)",
        images: ["data:image/png;base64,AAAA"],
      }),
    });

    const out = await h.tool("yui_read_file").execute({ path: "/tmp/pic.png" });

    expect(out).toEqual({
      text: "Image (image/png, 4x4, 80 bytes)",
      images: ["data:image/png;base64,AAAA"],
    });
  });

  it("reports OS-denied folders and invokes the OS recovery callback", async () => {
    const h = harness({
      readFile: async () => ({ status: "os_permission_denied", path: "/Users/alice/Desktop" }),
    });

    const out = await h.tool("yui_read_file").execute({ path: "/Users/alice/Desktop" });

    expect(out).toBe("error: OS denied access to /Users/alice/Desktop");
    expect(h.onOsPermissionDenied).toHaveBeenCalledExactlyOnceWith("/Users/alice/Desktop");
  });
});
