/** yui.plugins.add and remove wait for the user's Allow, answer the host's outcome as text, and never return a secret. */

import { afterEach, describe, expect, it, vi } from "vitest";
import { runNamespace } from "../../../io/chat/tools/run/namespace-test-run";
import type {
  PluginDecision,
  PluginOutcome,
  RequestPlugin,
} from "../../../io/chat/tools/run/plugin-request-frame";
import type {
  AgentOutcome,
  AgentPreview,
  McpHost,
  PluginHostPlugin,
  PluginHostSnapshot,
} from "../../../io/mcp-host/mcp-host";
import { createPluginsApi } from "./plugins-api";

const SPEC = {
  name: "notes",
  description: "I can read your notes.",
  mcpServers: { files: { command: "npx", args: ["-y", "notes-server"] } },
  secrets: ["NOTES_KEY"],
};
const ADD = `return await yui.plugins.add(${JSON.stringify(SPEC)})`;

function plugin(over: Partial<PluginHostPlugin>): PluginHostPlugin {
  return {
    id: "notes",
    version: null,
    description: "Reads notes.",
    source: "agent",
    path: "/plugins/agent/notes-1",
    enabled: true,
    consented: true,
    error: null,
    servers: [],
    tools: [],
    skills: [],
    hidden: [],
    ...over,
  };
}

const PREVIEW: AgentPreview = {
  approval: { id: "notes", generation: null },
  servers: [{ name: "files", command: "npx -y notes-server", was: null }],
  files: [],
  filesChanged: null,
  env: [],
  secrets: [{ name: "NOTES_KEY", saved: false }],
  skills: [],
};

const RUNNING: AgentOutcome = {
  revision: 1,
  servers: [{ name: "files", status: "running" }],
  tools: ["search_notes", "read_note"],
};

/** A host whose snapshot is `snapshot` until a test replaces it with `publish`. */
function fakeHost(snapshot: PluginHostSnapshot | null = { revision: 1, plugins: [] }) {
  let latest = snapshot;
  const listeners = new Set<(next: PluginHostSnapshot) => void>();
  const host = {
    snapshot: vi.fn(() => latest),
    call: vi.fn<McpHost["call"]>(async () => ({
      content: [{ type: "text", text: "found" }],
      isError: false,
    })),
    cancel: vi.fn<McpHost["cancel"]>(async () => {}),
    skill: vi.fn<McpHost["skill"]>(async () => ""),
    subscribe: (listener: (next: PluginHostSnapshot) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    agentPreview: vi.fn<McpHost["agentPreview"]>(async () => PREVIEW),
    agentToken: vi.fn<McpHost["agentToken"]>(async (id) => ({ id, generation: 4 })),
    agentPut: vi.fn<McpHost["agentPut"]>(async () => RUNNING),
    agentRemove: vi.fn<McpHost["agentRemove"]>(async () => {}),
    readSnapshot: vi.fn<McpHost["readSnapshot"]>(async () => latest!),
  } satisfies McpHost;
  const publish = (next: PluginHostSnapshot): void => {
    latest = next;
    for (const listener of listeners) listener(next);
  };
  return { host, publish };
}

/** A request that answers `decision` and records how the card was settled. */
function fakeRequest(decision: PluginDecision) {
  const settled: PluginOutcome[] = [];
  const request = vi.fn<RequestPlugin>(async () => ({
    decision,
    settle: (outcome) => settled.push(outcome),
  }));
  return { request, settled };
}

/** The snapshot after the put: the plugin with its new tool. */
const WITH_SEARCH: PluginHostSnapshot = {
  revision: 2,
  plugins: [
    plugin({
      tools: [
        {
          name: "search_notes",
          server: "notes/files",
          description: "Searches.",
          inputSchema: {},
          meta: null,
        },
      ],
    }),
  ],
};
const SEARCH_RUNNING: AgentOutcome = { ...RUNNING, revision: 2, tools: ["search_notes"] };
const ADD_THEN_CALL = `${ADD.replace("return ", "const added = ")}; return [added, (await yui.plugins.call("search_notes", {})).text]`;

const ALLOW: PluginDecision = { secrets: { NOTES_KEY: "sk-live-123" } };

function run(host: McpHost, request: RequestPlugin, code: string) {
  return runNamespace("plugins", createPluginsApi({ host, request }).methods, code);
}

afterEach(() => {
  vi.useRealTimers();
});

describe("yui.plugins.add", () => {
  it("adds after Allow, hands the secret only to the host, and answers the running tools", async () => {
    const { host } = fakeHost();
    const { request, settled } = fakeRequest(ALLOW);

    const result = await run(host, request, ADD);

    expect(result).toMatchObject({
      status: "completed",
      result: "running: 2 tools (search_notes, read_note)",
    });
    expect(host.agentPut).toHaveBeenCalledTimes(1);
    const [spec, secrets, approval, deadlineMs] = vi.mocked(host.agentPut).mock.calls[0]!;
    expect([spec, secrets, approval]).toEqual([
      SPEC,
      { NOTES_KEY: "sk-live-123" },
      { id: "notes", generation: null },
    ]);
    expect(deadlineMs).toBeGreaterThan(44_000);
    expect(deadlineMs).toBeLessThanOrEqual(45_000);
    expect(settled).toEqual([{ ok: true }]);
  });

  it("forwards the why on the request", async () => {
    const { host } = fakeHost();
    const { request } = fakeRequest(ALLOW);

    await run(
      host,
      request,
      `return await yui.plugins.add(${JSON.stringify(SPEC)}, { why: "So I can read your notes." })`,
    );

    const [asked] = vi.mocked(request).mock.calls[0]!;
    expect(asked.why).toBe("So I can read your notes.");
  });

  it.each([
    ["omitted opts", ""],
    ["null opts", ", null"],
    ["an empty why", ', { why: "" }'],
  ])("omits the why key with %s", async (_label, opts) => {
    const { host } = fakeHost();
    const { request } = fakeRequest(ALLOW);

    await run(host, request, `return await yui.plugins.add(${JSON.stringify(SPEC)}${opts})`);

    const [asked] = vi.mocked(request).mock.calls[0]!;
    expect(Object.hasOwn(asked, "why")).toBe(false);
  });

  it.each([
    ["a string opts", ', "bad"', "opts must be an object"],
    ["an array opts", ", []", "opts must be an object"],
    ["a non-string why", ", { why: 5 }", "why must be a string"],
  ])("throws for %s, without calling the host or the user", async (_label, opts, message) => {
    const { host } = fakeHost();
    const { request } = fakeRequest(ALLOW);

    await expect(
      run(host, request, `return await yui.plugins.add(${JSON.stringify(SPEC)}${opts})`),
    ).resolves.toMatchObject({
      status: "error",
      error: `Error: yui.plugins.add: ${message}`,
    });
    expect(host.snapshot).not.toHaveBeenCalled();
    expect(host.agentPreview).not.toHaveBeenCalled();
    expect(host.agentToken).not.toHaveBeenCalled();
    expect(host.agentPut).not.toHaveBeenCalled();
    expect(host.agentRemove).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    ["denied", "denied"],
    ["no answer", "denied: no answer in 60 s"],
  ] as const)("answers a %s decision as %j and adds nothing", async (decision, answer) => {
    const { host } = fakeHost();
    const { request } = fakeRequest(decision);

    await expect(run(host, request, ADD)).resolves.toMatchObject({ result: answer });
    expect(host.agentPut).not.toHaveBeenCalled();
  });

  it("answers an id another plugin holds as id taken, without asking the user", async () => {
    const { host } = fakeHost({ revision: 1, plugins: [plugin({ source: "local" })] });
    host.agentPreview.mockRejectedValue("id taken");
    const { request } = fakeRequest(ALLOW);

    await expect(run(host, request, ADD)).resolves.toMatchObject({ result: "error: id taken" });
    expect(request).not.toHaveBeenCalled();
  });

  it("answers a field the host refuses as its text, without asking the user", async () => {
    const { host } = fakeHost();
    host.agentPreview.mockRejectedValue("invalid description: 1 to 300 characters");
    const { request } = fakeRequest(ALLOW);

    await expect(run(host, request, ADD)).resolves.toMatchObject({
      result: "invalid description: 1 to 300 characters",
    });
    expect(request).not.toHaveBeenCalled();
  });

  it("asks an update of its own agent plugin with the old command beside the new", async () => {
    const { host } = fakeHost({ revision: 1, plugins: [plugin({})] });
    host.agentPreview.mockResolvedValue({
      ...PREVIEW,
      approval: { id: "notes", generation: 3 },
      servers: [{ name: "files", command: "npx -y notes-server", was: "npx -y old-notes" }],
      filesChanged: [],
      secrets: [{ name: "NOTES_KEY", saved: true }],
    });
    const { request } = fakeRequest(ALLOW);

    await run(host, request, ADD);

    expect(request).toHaveBeenCalledTimes(1);
    const [asked] = vi.mocked(request).mock.calls[0]!;
    expect(asked).toEqual({
      kind: "update",
      plugin: {
        id: "notes",
        description: "I can read your notes.",
        servers: [{ name: "files", command: "npx -y notes-server", was: "npx -y old-notes" }],
        files: [],
        filesChanged: [],
        env: [],
        secrets: [{ name: "NOTES_KEY", saved: true }],
        skills: [],
      },
      expected_generation: 3,
    });
    expect(vi.mocked(host.agentPut).mock.calls[0]![2]).toEqual({ id: "notes", generation: 3 });
  });

  it("answers a failed server with its phase, reason and the log tail, and shows the reason on the card", async () => {
    const { host } = fakeHost();
    host.agentPut.mockResolvedValue({
      revision: 1,
      servers: [{ name: "files", status: "failed", phase: "spawn", reason: "npx: not found" }],
      tools: [],
      logTail: ["[files] starting", "[files] npx: not found"],
    });
    const { request, settled } = fakeRequest(ALLOW);

    await expect(run(host, request, ADD)).resolves.toMatchObject({
      result: "failed: files spawn: npx: not found\nlog:\n[files] starting\n[files] npx: not found",
    });
    expect(settled).toEqual([{ ok: false, reason: "files spawn: npx: not found" }]);
  });

  it("settles a start timeout with its code while the answer keeps its text", async () => {
    const { host } = fakeHost();
    host.agentPut.mockResolvedValue({
      revision: 1,
      servers: [
        {
          name: "files",
          status: "failed",
          phase: "initialize",
          reason: "server did not start within 30 s",
          code: "start_timeout",
        },
      ],
      tools: [],
      logTail: ["[files] starting"],
    });
    const { request, settled } = fakeRequest(ALLOW);

    await expect(run(host, request, ADD)).resolves.toMatchObject({
      result: "failed: files initialize: server did not start within 30 s\nlog:\n[files] starting",
    });
    expect(settled).toEqual([
      {
        ok: false,
        reason: "files initialize: server did not start within 30 s",
        code: "start_timeout",
      },
    ]);
  });

  it("answers an exited server that gave no reason by its name and status", async () => {
    const { host } = fakeHost();
    host.agentPut.mockResolvedValue({
      revision: 1,
      servers: [{ name: "files", status: "exited" }],
      tools: [],
      logTail: ["[files] bye"],
    });
    const { request, settled } = fakeRequest(ALLOW);

    await expect(run(host, request, ADD)).resolves.toMatchObject({
      result: "failed: files exited\nlog:\n[files] bye",
    });
    expect(settled).toEqual([{ ok: false, reason: "files exited" }]);
  });

  it("answers servers still starting at the deadline", async () => {
    const { host } = fakeHost();
    host.agentPut.mockResolvedValue({
      revision: 1,
      servers: [
        { name: "files", status: "starting" },
        { name: "index", status: "running" },
      ],
      tools: ["read_note"],
    });
    const { request, settled } = fakeRequest(ALLOW);

    await expect(run(host, request, ADD)).resolves.toMatchObject({
      result: "starting: files (call yui.plugins.list() again later)",
    });
    expect(settled).toEqual([{ ok: true }]);
  });

  it.each([
    "changed while waiting",
    "timed out",
  ])("answers a host refusal after Allow as %j and shows it on the card", async (refusal) => {
    const { host } = fakeHost();
    host.agentPut.mockRejectedValue(refusal);
    const { request, settled } = fakeRequest(ALLOW);

    await expect(run(host, request, ADD)).resolves.toMatchObject({ result: refusal });
    expect(settled).toEqual([{ ok: false, reason: refusal }]);
  });

  it("answers once the snapshot holds the new tools, so the same script can call them", async () => {
    const { host, publish } = fakeHost({ revision: 1, plugins: [] });
    host.agentPut.mockImplementation(async () => {
      setTimeout(() => publish(WITH_SEARCH));
      return SEARCH_RUNNING;
    });
    const { request } = fakeRequest(ALLOW);

    await expect(run(host, request, ADD_THEN_CALL)).resolves.toMatchObject({
      status: "completed",
      result: ["running: 1 tools (search_notes)", "found"],
    });
  });

  it("reads the snapshot itself when no newer one arrives within a second", async () => {
    vi.useFakeTimers();
    const { host, publish } = fakeHost({ revision: 1, plugins: [] });
    const put = new Promise<void>((resolve) => {
      host.agentPut.mockImplementation(async () => {
        resolve();
        return SEARCH_RUNNING;
      });
    });
    host.readSnapshot.mockImplementation(async () => {
      publish(WITH_SEARCH);
      return WITH_SEARCH;
    });
    const { request } = fakeRequest(ALLOW);

    const result = run(host, request, ADD_THEN_CALL);
    await put;
    await vi.advanceTimersByTimeAsync(1_000);

    await expect(result).resolves.toMatchObject({
      status: "completed",
      result: ["running: 1 tools (search_notes)", "found"],
    });
  });

  it.each([
    ['"notes"', "plugin must be an object"],
    ["{ name: 5 }", "name must be a string"],
    ['{ name: "notes", description: "d" }', "mcpServers must be an object"],
    [
      '{ name: "notes", description: "d", mcpServers: {}, files: { "a.md": 1 } }',
      "files must be an object of strings",
    ],
  ])("throws for the plugin %s, without asking the host", async (plugin, message) => {
    const { host } = fakeHost();
    const { request } = fakeRequest(ALLOW);

    await expect(
      run(host, request, `return await yui.plugins.add(${plugin})`),
    ).resolves.toMatchObject({ status: "error", error: `Error: yui.plugins.add: ${message}` });
    expect(host.agentPreview).not.toHaveBeenCalled();
  });
});

describe("yui.plugins.remove", () => {
  it("removes an agent plugin after Allow with the token it asked under", async () => {
    const { host } = fakeHost({ revision: 1, plugins: [plugin({})] });
    const { request, settled } = fakeRequest({ secrets: {} });

    await expect(
      run(host, request, 'return await yui.plugins.remove("notes")'),
    ).resolves.toMatchObject({ result: "removed" });
    expect(vi.mocked(request).mock.calls[0]![0]).toMatchObject({
      kind: "remove",
      plugin: { id: "notes", description: "Reads notes." },
      expected_generation: 4,
    });
    const [approval, deadlineMs] = vi.mocked(host.agentRemove).mock.calls[0]!;
    expect(approval).toEqual({ id: "notes", generation: 4 });
    expect(deadlineMs).toBeGreaterThan(44_000);
    expect(settled).toEqual([{ ok: true }]);
  });

  it("forwards the why on the request", async () => {
    const { host } = fakeHost({ revision: 1, plugins: [plugin({})] });
    const { request } = fakeRequest({ secrets: {} });

    await run(
      host,
      request,
      'return await yui.plugins.remove("notes", { why: "Cleaning up the old tool." })',
    );

    const [asked] = vi.mocked(request).mock.calls[0]!;
    expect(asked.why).toBe("Cleaning up the old tool.");
  });

  it.each([
    ["omitted opts", ""],
    ["null opts", ", null"],
    ["an empty why", ', { why: "" }'],
  ])("omits the why key with %s", async (_label, opts) => {
    const { host } = fakeHost({ revision: 1, plugins: [plugin({})] });
    const { request } = fakeRequest({ secrets: {} });

    await run(host, request, `return await yui.plugins.remove("notes"${opts})`);

    const [asked] = vi.mocked(request).mock.calls[0]!;
    expect(Object.hasOwn(asked, "why")).toBe(false);
  });

  it.each([
    ["a string opts", ', "bad"', "opts must be an object"],
    ["an array opts", ", []", "opts must be an object"],
    ["a non-string why", ", { why: 5 }", "why must be a string"],
  ])("throws for %s, without calling the host or the user", async (_label, opts, message) => {
    const { host } = fakeHost({ revision: 1, plugins: [plugin({})] });
    const { request } = fakeRequest({ secrets: {} });

    await expect(
      run(host, request, `return await yui.plugins.remove("notes"${opts})`),
    ).resolves.toMatchObject({
      status: "error",
      error: `Error: yui.plugins.remove: ${message}`,
    });
    expect(host.snapshot).not.toHaveBeenCalled();
    expect(host.agentPreview).not.toHaveBeenCalled();
    expect(host.agentToken).not.toHaveBeenCalled();
    expect(host.agentPut).not.toHaveBeenCalled();
    expect(host.agentRemove).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    ["a local plugin", [plugin({ source: "local" })], "error: not added by an agent"],
    ["an unknown name", [], "error: unknown plugin: notes"],
  ])("answers %s as an error, without asking the user", async (_label, plugins, answer) => {
    const { host } = fakeHost({ revision: 1, plugins });
    const { request } = fakeRequest({ secrets: {} });

    await expect(
      run(host, request, 'return await yui.plugins.remove("notes")'),
    ).resolves.toMatchObject({ result: answer });
    expect(request).not.toHaveBeenCalled();
  });

  it("answers a token the host cannot read as an error, without asking the user", async () => {
    const { host } = fakeHost({ revision: 1, plugins: [plugin({})] });
    host.agentToken.mockRejectedValue("state.json: unreadable");
    const { request } = fakeRequest({ secrets: {} });

    await expect(
      run(host, request, 'return await yui.plugins.remove("notes")'),
    ).resolves.toMatchObject({ result: "error: state.json: unreadable" });
    expect(request).not.toHaveBeenCalled();
  });

  it("answers a change while the card waited, and a Deny", async () => {
    const changed = fakeHost({ revision: 1, plugins: [plugin({})] });
    changed.host.agentRemove.mockRejectedValue("changed while waiting");
    const denied = fakeHost({ revision: 1, plugins: [plugin({})] });
    const code = 'return await yui.plugins.remove("notes")';

    await expect(
      run(changed.host, fakeRequest({ secrets: {} }).request, code),
    ).resolves.toMatchObject({ result: "changed while waiting" });
    await expect(run(denied.host, fakeRequest("denied").request, code)).resolves.toMatchObject({
      result: "denied",
    });
    expect(denied.host.agentRemove).not.toHaveBeenCalled();
  });
});
