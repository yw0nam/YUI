// A tool call of a YUI chat's running turn, sent as a `tool_status` frame.
import type { Hub } from "./hub.js";

// The expression tool is the character's own gesture, not work the agent is doing.
const SKIPPED = new Set(["generate_express"]);

export function toolStatus(hub: Hub, sessionKey: string | undefined, toolName: string, state: "running" | "done" | "failed"): void {
  const chat = hub.find(sessionKey);
  if (!chat?.turnId || SKIPPED.has(toolName)) return;
  hub.send(chat.chatId, { type: "tool_status", turn_id: chat.turnId, state, tool_id: toolName });
}
