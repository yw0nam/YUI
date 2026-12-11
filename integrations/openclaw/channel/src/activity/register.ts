// The OpenClaw hooks that report a YUI chat's sub-agents and tool calls.
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/core";
import { closeDelegation, locate } from "./hub.js";
import { SpawnTasks } from "./spawn-tasks.js";
import { toolFailed, toolStatus } from "./tool-status.js";

const SPAWN_TOOL = "sessions_spawn";

export function registerActivity(api: OpenClawPluginApi): void {
  const tasks = new SpawnTasks();
  api.on("subagent_spawned", (event, ctx) => {
    const found = locate(ctx.requesterSessionKey);
    if (found) {
      const text = tasks.take(ctx.requesterSessionKey) ?? event.label;
      found.hub.delegations.open(found.chat.chatId, event.childSessionKey, text, event.agentId);
    }
  });
  // The sub-agent's end reaches the plugin as both of these; the first to arrive closes it.
  api.on("subagent_ended", (event) => closeDelegation(event.targetSessionKey, event.outcome));
  api.on("subagent_progress", (event) => {
    if (event.phase === "ended") closeDelegation(event.childSessionKey, event.outcome);
  });
  api.on("before_tool_call", (event, ctx) => {
    if (event.toolName === SPAWN_TOOL && ctx.sessionKey && locate(ctx.sessionKey)) tasks.note(ctx.sessionKey, event.toolCallId, event.params);
    toolStatus(ctx.sessionKey, event.toolName, "running", event.toolCallId);
  });
  api.on("after_tool_call", (event, ctx) => {
    if (event.toolName === SPAWN_TOOL) tasks.settle(event.toolCallId);
    toolStatus(ctx.sessionKey, event.toolName, toolFailed(event) ? "failed" : "done", event.toolCallId);
  });
}
