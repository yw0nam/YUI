import { afterEach, describe, expect, it, vi } from "vitest";
import entry from "../index.js";
import {
  CHAT,
  fixtures,
  gate,
  KEY,
  MINTED,
  NO_DELEGATIONS,
  READY,
  render,
  SESSION,
  startYui,
  toolNamed,
  turn,
  turnEnd,
  until,
  type Client,
  type Frame,
  type Yui,
} from "../test-support/yui.js";

type Handler = (event: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;

/** The OpenClaw hooks the entry registers, as the host would call them. */
function registeredHooks(): Record<string, Handler | undefined> {
  const hooks: Record<string, Handler | undefined> = {};
  entry.register({
    registrationMode: "full",
    runtime: {},
    registerChannel: () => {},
    registerTool: () => {},
    on: (name: string, handler: Handler) => {
      hooks[name] = handler;
    },
  } as never);
  return hooks;
}

/** Reads frames while advancing fake timers, so a frame a timer sends arrives. */
async function takeWithClock(client: Client, count: number, advanceMs = 0): Promise<Frame[]> {
  if (advanceMs > 0) await vi.advanceTimersByTimeAsync(advanceMs);
  const pending = client.take(count, 30);
  let done = false;
  pending.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  while (!done) {
    await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(10);
  }
  return pending;
}

const CHILD = "agent:main:subagent:7c1e";
const SPAWN = { childSessionKey: CHILD, agentId: "main", label: "Sort the regression test list\nthen stop", runId: "r1", mode: "run" };
const OTHER = "agent:main:cron:nightly";
const BACKGROUND = {
  sessionKey: SESSION,
  runId: "r-bg",
  channelId: CHAT,
  requester: { channel: "yui", accountId: "default" },
};

let yui: Yui | undefined;
let second: Yui | undefined;
afterEach(async () => {
  await yui?.close();
  await second?.close();
  yui = second = undefined;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** A YUI chat with a turn running, and the hooks registered. */
async function runningChat() {
  const release = gate();
  yui = await startYui({ dispatch: () => release.promise });
  const hooks = registeredHooks();
  const client = await yui.ready();
  await client.send(turn("1"));
  await until(() => yui?.dispatched.length === 1);
  return { hooks, client };
}

const OPENED = (frame: Frame) => frame.items.map((item: Record<string, unknown>) => item.id);

describe("delegations", () => {
  it("lists a sub-agent of the chat's session as running, then done", async () => {
    const { hooks, client } = await runningChat();
    await hooks.subagent_spawned?.(SPAWN, { requesterSessionKey: SESSION, childSessionKey: CHILD });
    expect(await client.take(1)).toEqual([
      {
        type: "delegations",
        items: [{ id: CHILD, title: "Sort the regression test list", started_at: expect.any(Number), state: "running" }],
      },
    ]);
    await hooks.subagent_ended?.({ targetSessionKey: CHILD, targetKind: "subagent", reason: "done", outcome: "ok" }, { requesterSessionKey: SESSION });
    expect(await client.take(1)).toEqual([
      {
        type: "delegations",
        items: [
          {
            id: CHILD,
            title: "Sort the regression test list",
            started_at: expect.any(Number),
            state: "done",
            ended_at: expect.any(Number),
            status: "ok",
          },
        ],
      },
    ]);
  });

  it("closes a sub-agent as error when it timed out, and once only", async () => {
    const { hooks, client } = await runningChat();
    await hooks.subagent_spawned?.(SPAWN, { requesterSessionKey: SESSION });
    await client.take(1);
    await hooks.subagent_progress?.({ phase: "ended", runId: "r1", childSessionKey: CHILD, outcome: "timeout" }, { requesterSessionKey: SESSION });
    await hooks.subagent_ended?.({ targetSessionKey: CHILD, targetKind: "subagent", reason: "done", outcome: "ok" }, {});
    await hooks.subagent_spawned?.({ ...SPAWN, childSessionKey: "agent:main:subagent:2", label: "Second" }, { requesterSessionKey: SESSION });
    const frames = await client.take(2);
    expect(frames.map((frame) => frame.items.map((item: Record<string, unknown>) => item.status ?? item.state))).toEqual([
      ["error"],
      ["error", "running"],
    ]);
  });

  it("ignores a sub-agent that no YUI chat asked for", async () => {
    const { hooks, client } = await runningChat();
    await hooks.subagent_spawned?.({ ...SPAWN, childSessionKey: "agent:main:subagent:other" }, { requesterSessionKey: OTHER });
    await hooks.subagent_spawned?.(SPAWN, { requesterSessionKey: SESSION });
    const frames = await client.take(1);
    expect(frames.map((frame) => frame.items.map((item: Record<string, unknown>) => item.id))).toEqual([[CHILD]]);
  });

  it.each([
    ["cuts a long title to 120 code points", "😀".repeat(125), "😀".repeat(120)],
    ["names a sub-agent with no label by its agent", undefined, "worker"],
  ])("%s", async (_name, label, title) => {
    const { hooks, client } = await runningChat();
    await hooks.subagent_spawned?.({ ...SPAWN, agentId: "worker", label }, { requesterSessionKey: SESSION });
    const frames = await client.take(1);
    expect(frames.map((frame) => frame.items.map((item: Record<string, unknown>) => item.title))).toEqual([[title]]);
  });

  it("keeps 50 delegations, dropping the oldest finished one first", async () => {
    const { hooks, client } = await runningChat();
    const spawn = (n: number) => hooks.subagent_spawned?.({ ...SPAWN, childSessionKey: `agent:main:subagent:${n}` }, { requesterSessionKey: SESSION });
    for (let n = 0; n < 50; n++) await spawn(n);
    await hooks.subagent_ended?.({ targetSessionKey: "agent:main:subagent:3", targetKind: "subagent", reason: "done", outcome: "ok" }, {});
    await spawn(50);
    const frames = await client.take(52, 5000);
    const ids = OPENED(frames[51]);
    expect(ids).toHaveLength(50);
    expect(ids).not.toContain("agent:main:subagent:3");
    expect(ids.at(-1)).toBe("agent:main:subagent:50");
  });

  it("titles a delegation with the first line of the task its session spawned it with, once", async () => {
    const { hooks, client } = await runningChat();
    const spawn = { toolName: "sessions_spawn", params: { task: "Sort the regression list\nthen report" }, toolCallId: "t1" };
    await hooks.before_tool_call?.(spawn, { sessionKey: SESSION, toolName: "sessions_spawn" });
    await hooks.subagent_spawned?.({ ...SPAWN, label: undefined }, { requesterSessionKey: SESSION });
    await hooks.subagent_spawned?.({ ...SPAWN, childSessionKey: "agent:main:subagent:2", label: "Second" }, { requesterSessionKey: SESSION });
    await hooks.after_tool_call?.(spawn, { sessionKey: SESSION, toolName: "sessions_spawn" });
    const titles = (await client.take(4)).filter((frame) => frame.type === "delegations").map((frame) => frame.items.map((item: Record<string, unknown>) => item.title));
    expect(titles).toEqual([["Sort the regression list"], ["Sort the regression list", "Second"]]);
  });

  it("forgets the task of a spawn that never started a sub-agent", async () => {
    const { hooks, client } = await runningChat();
    const failed = { toolName: "sessions_spawn", params: { task: "Never started" }, toolCallId: "t1" };
    await hooks.before_tool_call?.(failed, { sessionKey: SESSION, toolName: "sessions_spawn" });
    await hooks.after_tool_call?.({ ...failed, error: "spawn refused" }, { sessionKey: SESSION, toolName: "sessions_spawn" });
    await hooks.subagent_spawned?.({ ...SPAWN, label: "Later" }, { requesterSessionKey: SESSION });
    const titles = (await client.take(3)).filter((frame) => frame.type === "delegations").map((frame) => frame.items.map((item: Record<string, unknown>) => item.title));
    expect(titles).toEqual([["Later"]]);
  });

  it("forgets the task of a spawn call that carries no call id", async () => {
    const { hooks, client } = await runningChat();
    const unpaired = { toolName: "sessions_spawn", params: { task: "Never started" } };
    await hooks.before_tool_call?.(unpaired, { sessionKey: SESSION, toolName: "sessions_spawn" });
    await hooks.after_tool_call?.({ ...unpaired, error: "spawn refused" }, { sessionKey: SESSION, toolName: "sessions_spawn" });
    await hooks.subagent_spawned?.({ ...SPAWN, label: "Later" }, { requesterSessionKey: SESSION });
    const titles = (await client.take(3)).filter((frame) => frame.type === "delegations").map((frame) => frame.items.map((item: Record<string, unknown>) => item.title));
    expect(titles).toEqual([["Later"]]);
  });

  it("leaves no task for a chat from a spawn call made before the session was a YUI chat", async () => {
    const release = gate();
    yui = await startYui({ dispatch: () => release.promise });
    const hooks = registeredHooks();
    const client = await yui.ready();
    const early = { toolName: "sessions_spawn", params: { task: "Before the chat existed" }, toolCallId: "t0" };
    await hooks.before_tool_call?.(early, { sessionKey: SESSION, toolName: "sessions_spawn" });
    await client.send(turn("1"));
    await until(() => yui?.dispatched.length === 1);
    await hooks.subagent_spawned?.({ ...SPAWN, label: "Later" }, { requesterSessionKey: SESSION });
    const titles = (await client.take(1)).map((frame) => frame.items.map((item: Record<string, unknown>) => item.title));
    expect(titles).toEqual([["Later"]]);
  });

  it("sends the chat's list right after ready: empty for a new chat, then what runs", async () => {
    const { hooks } = await runningChat();
    const first = await yui?.connect();
    expect((await first?.take(2))?.map((frame) => [frame.type, frame.items])).toEqual([
      ["ready", undefined],
      ["delegations", []],
    ]);
    await hooks.subagent_spawned?.(SPAWN, { requesterSessionKey: SESSION });
    await first?.take(1);
    const next = await yui?.connect();
    expect((await next?.take(2))?.map((frame) => [frame.type, frame.items?.length])).toEqual([
      ["ready", undefined],
      ["delegations", 1],
    ]);
  });

  it("sends only the latest list to a client that was away while it changed", async () => {
    const { hooks, client } = await runningChat();
    client.close();
    await client.closed;
    await hooks.subagent_spawned?.(SPAWN, { requesterSessionKey: SESSION });
    await hooks.subagent_ended?.({ targetSessionKey: CHILD, targetKind: "subagent", reason: "done", outcome: "ok" }, {});
    const next = await yui?.connect();
    expect((await next?.take(4, 200))?.map((frame) => [frame.type, frame.items?.[0]?.state])).toEqual([
      ["ready", undefined],
      ["delegations", "done"],
    ]);
  });

  it("lists nothing after the chat resets", async () => {
    const { hooks, client } = await runningChat();
    await hooks.subagent_spawned?.(SPAWN, { requesterSessionKey: SESSION });
    await client.take(1);
    await client.send({ type: "reset" });
    expect(await client.take(1)).toEqual([{ type: "delegations", items: [] }]);
  });
});

describe("every running account", () => {
  it("keeps each account's delegations on its own socket, and survives the other account stopping", async () => {
    const release = gate();
    yui = await startYui({ dispatch: () => release.promise });
    second = await startYui({ accountId: "second", dispatch: () => release.promise });
    const hooks = registeredHooks();
    const first = await yui.ready();
    const other = await second.ready();
    await first.send(turn("1"));
    await other.send(turn("1"));
    await until(() => yui?.dispatched.length === 1 && second?.dispatched.length === 1);
    const SECOND_SESSION = `agent:main:yui:second:direct:${CHAT}`;
    const child = (key: string) => ({ ...SPAWN, childSessionKey: key });

    await hooks.subagent_spawned?.(child("agent:main:subagent:b"), { requesterSessionKey: SECOND_SESSION });
    expect((await other.take(1)).map(OPENED)).toEqual([["agent:main:subagent:b"]]);
    await hooks.subagent_spawned?.(child("agent:main:subagent:a"), { requesterSessionKey: SESSION });
    expect((await first.take(1)).map(OPENED)).toEqual([["agent:main:subagent:a"]]);

    await yui.close();
    yui = undefined;
    await hooks.subagent_ended?.({ targetSessionKey: "agent:main:subagent:b", targetKind: "subagent", reason: "done", outcome: "ok" }, {});
    expect((await other.take(1)).map(OPENED)).toEqual([["agent:main:subagent:b"]]);
    expect(await other.take(1, 100)).toEqual([]);
  });
});

describe("tool status", () => {
  it("reports a tool call of the running turn as running, then done or failed", async () => {
    const { hooks, client } = await runningChat();
    const ctx = { sessionKey: SESSION, toolName: "read_file" };
    const event = { toolName: "read_file", params: {} };
    await hooks.before_tool_call?.(event, ctx);
    await hooks.after_tool_call?.(event, ctx);
    await hooks.before_tool_call?.(event, ctx);
    await hooks.after_tool_call?.({ ...event, error: "no such file" }, ctx);
    const status = (state: string) => ({ type: "tool_status", turn_id: "1", state, tool_id: "read_file" });
    expect(await client.take(4)).toEqual([status("running"), status("done"), status("running"), status("failed")]);
  });

  it.each([
    ["a status the host reads as a failure", { status: "error" }],
    ["ok: false", { ok: false }],
    ["a timeout", { timedOut: true }],
    ["a non-zero exit code", { exitCode: 2 }],
  ])("reports %s in the result as failed though the hook carries no error", async (_name, details) => {
    const { hooks, client } = await runningChat();
    const ctx = { sessionKey: SESSION, toolName: "exec" };
    await hooks.after_tool_call?.({ toolName: "exec", params: {}, result: { content: [], details } }, ctx);
    await hooks.after_tool_call?.({ toolName: "exec", params: {}, result: { content: [], details: { status: "completed", exitCode: 0 } } }, ctx);
    expect((await client.take(2)).map((frame) => frame.state)).toEqual(["failed", "done"]);
  });

  it("sends a call id and the kind of each mapped tool, and neither for an unmapped one", async () => {
    const { hooks, client } = await runningChat();
    const call = (toolName: string, toolCallId?: string) =>
      hooks.before_tool_call?.({ toolName, params: {}, ...(toolCallId === undefined ? {} : { toolCallId }) }, { sessionKey: SESSION, toolName });
    await call("web_search", "c-1");
    await hooks.after_tool_call?.({ toolName: "web_search", params: {}, toolCallId: "c-1" }, { sessionKey: SESSION, toolName: "web_search" });
    await call("exec", "");
    await call("read", "c-3");
    await call("read_file", "c-4");
    expect(await client.take(5)).toEqual([
      { type: "tool_status", turn_id: "1", state: "running", tool_id: "web_search", call_id: "c-1", kind: "web" },
      { type: "tool_status", turn_id: "1", state: "done", tool_id: "web_search", call_id: "c-1", kind: "web" },
      { type: "tool_status", turn_id: "1", state: "running", tool_id: "exec", kind: "terminal" },
      { type: "tool_status", turn_id: "1", state: "running", tool_id: "read", call_id: "c-3", kind: "files" },
      { type: "tool_status", turn_id: "1", state: "running", tool_id: "read_file", call_id: "c-4" },
    ]);
  });

  it("keeps a reply the client missed through a long run of tool calls while it is away", async () => {
    const { hooks, client } = await runningChat();
    client.close();
    await client.closed;
    await yui?.sendText("The nightly job passed.", OTHER);
    const ctx = { sessionKey: SESSION, toolName: "read" };
    for (let n = 0; n < 20; n++) {
      await hooks.before_tool_call?.({ toolName: "read", params: {} }, ctx);
      await hooks.after_tool_call?.({ toolName: "read", params: {} }, ctx);
    }
    const back = yui?.connect();
    expect(await back?.take(4)).toEqual([
      READY,
      render(MINTED, ["The nightly job passed."]),
      turnEnd(MINTED),
      NO_DELEGATIONS,
    ]);
  });

  it("raises the files panel for a listing or search tool, and sends no kind for a name an object inherits", async () => {
    const { hooks, client } = await runningChat();
    const call = (toolName: string) => hooks.before_tool_call?.({ toolName, params: {} }, { sessionKey: SESSION, toolName });
    await call("ls");
    await call("grep");
    await call("find");
    await call("constructor");
    expect(await client.take(4)).toEqual([
      { type: "tool_status", turn_id: "1", state: "running", tool_id: "ls", kind: "files" },
      { type: "tool_status", turn_id: "1", state: "running", tool_id: "grep", kind: "files" },
      { type: "tool_status", turn_id: "1", state: "running", tool_id: "find", kind: "files" },
      { type: "tool_status", turn_id: "1", state: "running", tool_id: "constructor" },
    ]);
  });

  it("skips other sessions' tools, the expression tool, and calls with no turn running", async () => {
    const { hooks, client } = await runningChat();
    const call = (toolName: string, sessionKey: string) => hooks.before_tool_call?.({ toolName, params: {} }, { sessionKey, toolName });
    await call("exec", OTHER);
    await call("generate_express", SESSION);
    await call("read_file", SESSION);
    expect(await client.take(1)).toEqual([{ type: "tool_status", turn_id: "1", state: "running", tool_id: "read_file" }]);
    await client.send({ type: "stop", turn_ids: ["1"] });
    await client.take(1);
    await call("read_file", SESSION);
    expect(await client.take(1, 200)).toEqual([]);
  });
});

describe("background tool status", () => {
  it("reports a tool call with no client turn under a minted turn id, and ends the run 2 s after the model call completes", async () => {
    yui = await startYui();
    const hooks = registeredHooks();
    const client = await yui.ready();
    await hooks.before_tool_call?.({ toolName: "exec", params: {}, toolCallId: "c-1" }, BACKGROUND);
    const [running] = await client.take(1);
    expect(running).toEqual({
      type: "tool_status",
      turn_id: MINTED,
      state: "running",
      tool_id: "exec",
      call_id: "c-1",
      kind: "terminal",
    });
    const turnId = running.turn_id;
    await hooks.after_tool_call?.(
      { toolName: "exec", params: {}, toolCallId: "c-1", result: { details: { exitCode: 1 } } },
      { sessionKey: SESSION, runId: "r-bg" },
    );
    expect(await client.take(1)).toEqual([
      { type: "tool_status", turn_id: turnId, state: "failed", tool_id: "exec", call_id: "c-1", kind: "terminal" },
    ]);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await hooks.model_call_ended?.({ runId: "r-bg", outcome: "completed" }, { sessionKey: SESSION });
    await vi.advanceTimersByTimeAsync(1_900);
    await hooks.before_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    expect(await takeWithClock(client, 1)).toEqual([
      { type: "tool_status", turn_id: turnId, state: "running", tool_id: "read", kind: "files" },
    ]);
    await hooks.after_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    expect(await takeWithClock(client, 1)).toEqual([
      { type: "tool_status", turn_id: turnId, state: "done", tool_id: "read", kind: "files" },
    ]);
    await hooks.model_call_ended?.({ runId: "r-bg", outcome: "completed" }, { sessionKey: SESSION });
    expect(await takeWithClock(client, 1, 2_000)).toEqual([{ type: "turn_end", turn_id: turnId }]);
    await yui.close();
    yui = undefined;
    vi.useRealTimers();
  });

  it("ends the run at once when a model call ends on error", async () => {
    yui = await startYui();
    const hooks = registeredHooks();
    const client = await yui.ready();
    await hooks.before_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    const [running] = await client.take(1);
    await hooks.after_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    await client.take(1);
    await hooks.model_call_ended?.({ runId: "r-bg", sessionKey: SESSION, outcome: "error" }, {});
    expect(await client.take(1)).toEqual([turnEnd(running.turn_id)]);
  });

  it("cancels the settle timer when the next model call starts", async () => {
    yui = await startYui();
    const hooks = registeredHooks();
    const client = await yui.ready();
    await hooks.before_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    const [running] = await client.take(1);
    await hooks.after_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    await client.take(1);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await hooks.model_call_ended?.({ runId: "r-bg", outcome: "completed" }, { sessionKey: SESSION });
    await vi.advanceTimersByTimeAsync(1_500);
    await hooks.model_call_started?.({ runId: "r-bg", sessionKey: SESSION }, {});
    await vi.advanceTimersByTimeAsync(1_000);
    await hooks.before_tool_call?.({ toolName: "exec", params: {} }, BACKGROUND);
    expect(await takeWithClock(client, 1)).toEqual([
      { type: "tool_status", turn_id: running.turn_id, state: "running", tool_id: "exec", kind: "terminal" },
    ]);
    await yui.close();
    yui = undefined;
    vi.useRealTimers();
  });

  it("cancels the settle timer when a tool call starts, and holds the run while it is in flight", async () => {
    yui = await startYui();
    const hooks = registeredHooks();
    const client = await yui.ready();
    await hooks.before_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    const [running] = await client.take(1);
    await hooks.after_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    await client.take(1);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await hooks.model_call_ended?.({ runId: "r-bg", outcome: "completed" }, { sessionKey: SESSION });
    await vi.advanceTimersByTimeAsync(1_500);
    await hooks.before_tool_call?.({ toolName: "exec", params: {} }, BACKGROUND);
    expect(await takeWithClock(client, 1)).toEqual([
      { type: "tool_status", turn_id: running.turn_id, state: "running", tool_id: "exec", kind: "terminal" },
    ]);
    await hooks.model_call_ended?.({ runId: "r-bg", outcome: "completed" }, { sessionKey: SESSION });
    await vi.advanceTimersByTimeAsync(2_500);
    await hooks.after_tool_call?.({ toolName: "exec", params: {} }, BACKGROUND);
    expect(await takeWithClock(client, 1)).toEqual([
      { type: "tool_status", turn_id: running.turn_id, state: "done", tool_id: "exec", kind: "terminal" },
    ]);
    await hooks.model_call_ended?.({ runId: "r-bg", outcome: "completed" }, { sessionKey: SESSION });
    expect(await takeWithClock(client, 1, 2_000)).toEqual([turnEnd(running.turn_id)]);
    await yui.close();
    yui = undefined;
    vi.useRealTimers();
  });

  it("tracks in-flight tools of a background run even while a client turn is open", async () => {
    const reply = gate();
    yui = await startYui({ dispatch: () => reply.promise });
    const hooks = registeredHooks();
    const client = await yui.ready();
    // Background tool finishes inside a client turn: markFinished must still drop inFlight to 0.
    await hooks.before_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    const [running] = await client.take(1);
    await client.send(turn("1"));
    await until(() => yui?.dispatched.length === 1);
    await hooks.after_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    expect(await client.take(1)).toEqual([
      { type: "tool_status", turn_id: "1", state: "done", tool_id: "read", kind: "files" },
    ]);
    // A second background tool starting during the client turn must cancel the settle timer.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await hooks.model_call_ended?.({ runId: "r-bg", outcome: "completed" }, { sessionKey: SESSION });
    await vi.advanceTimersByTimeAsync(1_000);
    await hooks.before_tool_call?.({ toolName: "exec", params: {} }, BACKGROUND);
    expect(await takeWithClock(client, 1)).toEqual([
      { type: "tool_status", turn_id: "1", state: "running", tool_id: "exec", kind: "terminal" },
    ]);
    await hooks.model_call_ended?.({ runId: "r-bg", outcome: "completed" }, { sessionKey: SESSION });
    expect(await takeWithClock(client, 1, 2_100)).toEqual([]);
    // Once that tool finishes inside the client turn, the next model completion settles after 2 s.
    await hooks.after_tool_call?.({ toolName: "exec", params: {} }, BACKGROUND);
    expect(await takeWithClock(client, 1)).toEqual([
      { type: "tool_status", turn_id: "1", state: "done", tool_id: "exec", kind: "terminal" },
    ]);
    await hooks.model_call_ended?.({ runId: "r-bg", outcome: "completed" }, { sessionKey: SESSION });
    expect(await takeWithClock(client, 1, 2_000)).toEqual([turnEnd(running.turn_id)]);
    vi.useRealTimers();
    reply.open();
    await yui.close();
    yui = undefined;
  });

  it("pairs an after_tool_call that carries only the session key, and drops an orphan without minting", async () => {
    yui = await startYui();
    const hooks = registeredHooks();
    const client = await yui.ready();
    await hooks.before_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    const [running] = await client.take(1);
    await hooks.after_tool_call?.({ toolName: "read", params: {} }, { sessionKey: SESSION });
    expect(await client.take(1)).toEqual([{ type: "tool_status", turn_id: running.turn_id, state: "done", tool_id: "read", kind: "files" }]);
    await hooks.after_tool_call?.(
      { toolName: "read", params: {} },
      { sessionKey: SESSION, runId: "r-orphan", channelId: CHAT, requester: { channel: "yui", accountId: "default" } },
    );
    expect(await client.take(1, 200)).toEqual([]);
  });

  it("closes a tracked run on run_stopped by run id or by session key", async () => {
    yui = await startYui();
    const hooks = registeredHooks();
    const client = await yui.ready();
    await hooks.before_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    const [first] = await client.take(1);
    await hooks.run_stopped?.({ source: "client", sessions: [], runIds: ["r-bg"] }, {});
    expect(await client.take(1)).toEqual([{ type: "turn_end", turn_id: first.turn_id }]);
    await hooks.before_tool_call?.(
      { toolName: "read", params: {} },
      { sessionKey: SESSION, channelId: CHAT, requester: { channel: "yui", accountId: "default" } },
    );
    const [second] = await client.take(1);
    expect(second.turn_id).toEqual(expect.stringMatching(/^openclaw-\d{13}-2$/));
    await hooks.run_stopped?.({ source: "client", sessions: [{ agentId: "main", sessionKey: SESSION }], runIds: [] }, {});
    expect(await client.take(1)).toEqual([{ type: "turn_end", turn_id: second.turn_id }]);
  });

  it("mints no background run from a tool call after the client stopped the turn", async () => {
    const release = gate();
    yui = await startYui({ dispatch: () => release.promise });
    const hooks = registeredHooks();
    const client = await yui.ready();
    await client.send(turn("1"));
    await until(() => yui?.dispatched.length === 1);
    await client.send({ type: "stop", turn_ids: ["1"] });
    expect(await client.take(1)).toEqual([{ type: "turn_end", turn_id: "1" }]);
    const stopped = { ...BACKGROUND, runId: "r-stopped" };
    await hooks.before_tool_call?.({ toolName: "exec", params: {} }, stopped);
    expect(await client.take(1, 200)).toEqual([]);
    release.open();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await hooks.before_tool_call?.({ toolName: "exec", params: {} }, stopped);
    expect(await client.take(1)).toEqual([{ type: "tool_status", turn_id: MINTED, state: "running", tool_id: "exec", kind: "terminal" }]);
  });

  it("routes a background tool call to the chat its channel names, and drops a non-YUI one", async () => {
    yui = await startYui();
    const hooks = registeredHooks();
    const client = await yui.ready();
    const otherChat = "yui-other";
    const other = await yui.ready({ type: "hello", chat_id: otherChat, key: KEY, accepts: ["error"] });
    await hooks.before_tool_call?.(
      { toolName: "read", params: {} },
      { sessionKey: SESSION, runId: "r-other", channelId: otherChat, requester: { channel: "yui", accountId: "default" } },
    );
    expect(await other.take(1)).toEqual([{ type: "tool_status", turn_id: MINTED, state: "running", tool_id: "read", kind: "files" }]);
    expect(await client.take(1, 200)).toEqual([]);
    await hooks.after_tool_call?.({ toolName: "read", params: {} }, { sessionKey: SESSION, runId: "r-other" });
    expect(await other.take(1)).toEqual([
      { type: "tool_status", turn_id: expect.stringMatching(/^openclaw-\d{13}-1$/), state: "done", tool_id: "read", kind: "files" },
    ]);
    await hooks.before_tool_call?.(
      { toolName: "read", params: {} },
      { sessionKey: OTHER, runId: "r-tg", channelId: "4242", requester: { channel: "telegram", accountId: "default" } },
    );
    expect(await other.take(1, 200)).toEqual([]);
    other.close();
    await other.closed;
    await new Promise((resolve) => setTimeout(resolve, 50));
    await hooks.before_tool_call?.(
      { toolName: "read", params: {} },
      { sessionKey: OTHER, runId: "r-sole", requester: { channel: "yui", accountId: "default" } },
    );
    expect(await client.take(1)).toEqual([
      { type: "tool_status", turn_id: expect.stringMatching(/^openclaw-\d{13}-2$/), state: "running", tool_id: "read", kind: "files" },
    ]);
  });
});

describe("background runs", () => {
  it("renders and ends a backend-started reply under the background run's turn id", async () => {
    yui = await startYui();
    const hooks = registeredHooks();
    const client = await yui.ready();
    await hooks.before_tool_call?.({ toolName: "web_search", params: {} }, BACKGROUND);
    const [running] = await client.take(1);
    await yui.sendText("The job finished.", SESSION);
    expect(await client.take(2)).toEqual([render(running.turn_id, ["The job finished."]), turnEnd(running.turn_id)]);
    await hooks.model_call_ended?.({ runId: "r-bg", outcome: "error" }, { sessionKey: SESSION });
    expect(await client.take(1, 200)).toEqual([]);
  });

  it("ends a chat's background run when the chat resets", async () => {
    yui = await startYui();
    const hooks = registeredHooks();
    const client = await yui.ready();
    await hooks.before_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    const [running] = await client.take(1);
    await client.send({ type: "reset" });
    expect(await client.take(1)).toEqual([turnEnd(running.turn_id)]);
  });

  it("drops a chat's background runs when its socket is lost", async () => {
    yui = await startYui();
    const hooks = registeredHooks();
    const client = await yui.ready();
    await hooks.before_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    await client.take(1);
    client.close();
    await client.closed;
    await new Promise((resolve) => setTimeout(resolve, 50));
    const back = await yui.connect();
    await back.take(2);
    await hooks.after_tool_call?.({ toolName: "read", params: {} }, { sessionKey: SESSION, runId: "r-bg" });
    expect(await back.take(1, 150)).toEqual([]);
  });

  it("closes a background run after three idle minutes and clears its timer when the account stops", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const realNow = Date.now.bind(Date);
    let offset = 0;
    const now = vi.spyOn(Date, "now").mockImplementation(() => realNow() + offset);
    yui = await startYui();
    const hooks = registeredHooks();
    const client = await yui.ready();
    await hooks.before_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    const [running] = await client.take(1);
    await hooks.after_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    await client.take(1);
    offset = 100_000;
    vi.advanceTimersByTime(30_000);
    expect(await client.take(1, 150)).toEqual([]);
    offset = 180_000;
    vi.advanceTimersByTime(30_000);
    expect(await client.take(1)).toEqual([turnEnd(running.turn_id)]);
    await yui.close();
    yui = undefined;
    now.mockRestore();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps a run with a tool in flight past the idle TTL, and closes it after ten idle minutes", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const realNow = Date.now.bind(Date);
    let offset = 0;
    const now = vi.spyOn(Date, "now").mockImplementation(() => realNow() + offset);
    yui = await startYui();
    const hooks = registeredHooks();
    const client = await yui.ready();
    await hooks.before_tool_call?.({ toolName: "exec", params: {} }, BACKGROUND);
    const [running] = await client.take(1);
    offset = 180_000;
    vi.advanceTimersByTime(30_000);
    expect(await client.take(1, 150)).toEqual([]);
    offset = 540_000;
    vi.advanceTimersByTime(30_000);
    expect(await client.take(1, 150)).toEqual([]);
    offset = 600_000;
    vi.advanceTimersByTime(30_000);
    expect(await client.take(1)).toEqual([turnEnd(running.turn_id)]);
    await yui.close();
    yui = undefined;
    now.mockRestore();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sends a client tool call of a background run under the background turn id", async () => {
    yui = await startYui();
    const hooks = registeredHooks();
    const client = await yui.ready({ ...fixtures.client.hello, key: KEY });
    await hooks.before_tool_call?.({ toolName: "read", params: {} }, BACKGROUND);
    const [running] = await client.take(1);
    const result = toolNamed("body_action")?.execute("call-1", { action: "stand" });
    const [call] = await client.take(1);
    expect(call).toEqual({
      type: "tool_call",
      id: expect.any(String),
      turn_id: running.turn_id,
      name: "body_action",
      arguments: { action: "stand" },
    });
    await client.send({ type: "tool_result", id: call?.id, turn_id: running.turn_id, result: "ok" });
    expect(await result).toMatchObject({ content: [{ type: "text", text: "ok" }] });
  });
});
