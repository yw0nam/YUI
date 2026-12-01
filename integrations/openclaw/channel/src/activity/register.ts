// The OpenClaw hooks that report a YUI chat's sub-agents and tool calls.
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/core";
import { activeHub } from "./hub.js";
import { toolStatus } from "./tool-status.js";

export function registerActivity(api: OpenClawPluginApi): void {
  api.on("subagent_spawned", (event, ctx) => {
    const active = activeHub();
    const chat = active?.hub.find(ctx.requesterSessionKey);
    if (chat) active?.delegations.open(chat.chatId, event.childSessionKey, event.label, event.agentId);
  });
  // The sub-agent's end reaches the plugin as both of these; the first to arrive closes it.
  api.on("subagent_ended", (event) => activeHub()?.delegations.close(event.targetSessionKey, event.outcome));
  api.on("subagent_progress", (event) => {
    if (event.phase === "ended") activeHub()?.delegations.close(event.childSessionKey, event.outcome);
  });
  api.on("before_tool_call", (event, ctx) => {
    const active = activeHub();
    if (active) toolStatus(active.hub, ctx.sessionKey, event.toolName, "running");
  });
  api.on("after_tool_call", (event, ctx) => {
    const active = activeHub();
    if (active) toolStatus(active.hub, ctx.sessionKey, event.toolName, event.error === undefined ? "done" : "failed");
  });
}
