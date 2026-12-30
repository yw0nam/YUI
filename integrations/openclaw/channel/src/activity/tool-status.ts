// A tool call of a YUI chat's running turn, or of a background run with no client turn, sent as a `tool_status` frame.
import type { Frame } from "../transport/frames.js";
import { backgroundRun, locate, resolveBackgroundChat } from "./hub.js";

// The expression tool is the character's own gesture, not work the agent is doing.
const SKIPPED = new Set(["generate_express"]);

// The tool panel each built-in tool raises; a name outside this map sends no kind and shows as the terminal panel.
const KIND = new Map<string, "web" | "terminal" | "files">([
  ["web_search", "web"],
  ["web_fetch", "web"],
  ["x_search", "web"],
  ["browser", "web"],
  ["exec", "terminal"],
  ["bash", "terminal"],
  ["process", "terminal"],
  ["code_execution", "terminal"],
  ["read", "files"],
  ["write", "files"],
  ["edit", "files"],
  ["apply_patch", "files"],
  ["ls", "files"],
  ["grep", "files"],
  ["find", "files"],
]);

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

/** The parts of a tool hook's context that name the call's chat and run. */
export type ToolHookContext = {
  sessionKey?: string;
  runId?: string;
  channelId?: string;
  requester?: { channel?: string; accountId?: string };
};

function statusFrame(turnId: string, toolName: string, state: "running" | "done" | "failed", toolCallId?: string): Frame {
  const kind = KIND.get(toolName);
  return {
    type: "tool_status",
    turn_id: turnId,
    state,
    tool_id: toolName,
    ...(toolCallId ? { call_id: toolCallId } : {}),
    ...(kind ? { kind } : {}),
  };
}

/** A tool call starting: under the chat's open client turn, else under a background run it mints. */
export function toolStarted(
  event: { toolName: string; toolCallId?: string },
  ctx: ToolHookContext,
): void {
  if (SKIPPED.has(event.toolName)) return;
  const runKey = ctx.runId ?? ctx.sessionKey;
  const found = locate(ctx.sessionKey);
  if (found?.chat.turnId) {
    if (runKey) backgroundRun(runKey)?.hub.backgroundRuns.markRunning(runKey);
    found.hub.send(found.chat.chatId, statusFrame(found.chat.turnId, event.toolName, "running", event.toolCallId));
    return;
  }
  if (!runKey) return;
  const target = found
    ? { hub: found.hub, chatId: found.chat.chatId }
    : resolveBackgroundChat(ctx.requester?.accountId, ctx.channelId, ctx.requester?.channel);
  if (!target || target.hub.hasRunningWork(target.chatId)) {
    backgroundRun(runKey)?.hub.backgroundRuns.markRunning(runKey);
    return;
  }
  const turnId = target.hub.backgroundRuns.startOrGet(runKey, target.chatId, ctx.sessionKey, target.hub.mintTurnId);
  target.hub.send(target.chatId, statusFrame(turnId, event.toolName, "running", event.toolCallId));
}

/** A tool call ending: under the chat's open client turn, else under the background run already tracked. */
export function toolFinished(
  event: { toolName: string; toolCallId?: string; error?: string; result?: unknown },
  ctx: ToolHookContext,
): void {
  if (SKIPPED.has(event.toolName)) return;
  const state = toolFailed(event) ? "failed" : "done";
  const runKey = ctx.runId ?? ctx.sessionKey;
  const found = locate(ctx.sessionKey);
  if (found?.chat.turnId) {
    if (runKey) backgroundRun(runKey)?.hub.backgroundRuns.markFinished(runKey);
    found.hub.send(found.chat.chatId, statusFrame(found.chat.turnId, event.toolName, state, event.toolCallId));
    return;
  }
  if (!runKey) return;
  const run = backgroundRun(runKey);
  if (!run) return;
  run.hub.backgroundRuns.markFinished(runKey);
  run.hub.send(run.chatId, statusFrame(run.turnId, event.toolName, state, event.toolCallId));
}
