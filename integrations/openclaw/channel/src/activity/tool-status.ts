// A tool call of a YUI chat's running turn, sent as a `tool_status` frame.
import { locate } from "./hub.js";

// The expression tool is the character's own gesture, not work the agent is doing.
const SKIPPED = new Set(["generate_express"]);

// The statuses OpenClaw's terminal contract reads as a failed, blocked, timed-out or cancelled call.
const FAILURE_STATUSES = new Set([
  "error", "failed", "failure", "timeout", "timed_out", "blocked", "denied", "forbidden", "unavailable",
  "approval-unavailable", "disabled", "aborted", "cancelled", "canceled", "killed", "invalid",
]);

/** `after_tool_call` leaves `error` unset for some failed calls, so the result's `details` is read as the host reads it. */
export function toolFailed(event: { error?: string; result?: unknown }): boolean {
  if (event.error !== undefined) return true;
  const details = (event.result as { details?: Record<string, unknown> } | null | undefined)?.details;
  if (!details || typeof details !== "object") return false;
  const status = typeof details.status === "string" ? details.status.toLowerCase() : "";
  const { ok, success, exitCode } = details;
  return (
    ok === false ||
    success === false ||
    details.timedOut === true ||
    Boolean(details.error) ||
    (FAILURE_STATUSES.has(status) && ok !== true && success !== true) ||
    (status !== "completed" && typeof exitCode === "number" && Number.isFinite(exitCode) && exitCode !== 0)
  );
}

export function toolStatus(sessionKey: string | undefined, toolName: string, state: "running" | "done" | "failed"): void {
  const found = locate(sessionKey);
  if (!found?.chat.turnId || SKIPPED.has(toolName)) return;
  found.hub.send(found.chat.chatId, { type: "tool_status", turn_id: found.chat.turnId, state, tool_id: toolName });
}
