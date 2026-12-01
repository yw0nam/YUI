import { afterEach, describe, expect, it } from "vitest";
import entry from "../index.js";
import { gate, SESSION, startYui, turn, until, type Yui } from "../test-support/yui.js";

type Handler = (event: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;

/** The OpenClaw hooks the entry registers, as the host would call them. */
function registeredHooks(): Record<string, Handler | undefined> {
  const hooks: Record<string, Handler | undefined> = {};
  entry.register({
    registrationMode: "full",
    runtime: {},
    registerChannel: () => {},
    on: (name: string, handler: Handler) => {
      hooks[name] = handler;
    },
  } as never);
  return hooks;
}

const CHILD = "agent:main:subagent:7c1e";
const SPAWN = { childSessionKey: CHILD, agentId: "main", label: "Sort the regression test list\nthen stop", runId: "r1", mode: "run" };
const OTHER = "agent:main:cron:nightly";

let yui: Yui | undefined;
afterEach(async () => {
  await yui?.close();
  yui = undefined;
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

  it("lists nothing after the chat resets", async () => {
    const { hooks, client } = await runningChat();
    await hooks.subagent_spawned?.(SPAWN, { requesterSessionKey: SESSION });
    await client.take(1);
    await client.send({ type: "reset" });
    expect(await client.take(1)).toEqual([{ type: "delegations", items: [] }]);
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
