// The OpenClaw hooks that report a YUI chat's sub-agents and tool calls.
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/core";
import { closeDelegation, locate } from "./hub.js";
import { toolFailed, toolStatus } from "./tool-status.js";

export function registerActivity(api: OpenClawPluginApi): void {
  api.on("subagent_spawned", (event, ctx) => {
    const found = locate(ctx.requesterSessionKey);
    found?.hub.delegations.open(found.chat.chatId, event.childSessionKey, event.label, event.agentId);
  });
  // The sub-agent's end reaches the plugin as both of these; the first to arrive closes it.
  api.on("subagent_ended", (event) => closeDelegation(event.targetSessionKey, event.outcome));
  api.on("subagent_progress", (event) => {
    if (event.phase === "ended") closeDelegation(event.childSessionKey, event.outcome);
  });
  api.on("before_tool_call", (event, ctx) => toolStatus(ctx.sessionKey, event.toolName, "running"));
  api.on("after_tool_call", (event, ctx) =>
    toolStatus(ctx.sessionKey, event.toolName, toolFailed(event) ? "failed" : "done"),
  );
}
