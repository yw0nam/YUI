/**
 * Running a model's tool call on the client — the one owner both request transports use.
 * A transport maps its wire onto these calls and encodes the results back; what a call does and
 * when its results go back to the model is decided here.
 */

import type { ExpressArgs } from "../../../contract";
import { type ClientToolRegistry, type ClientToolResult, toolFailed } from "../tools/client-tools";
import { executeClientTool } from "../tools/execute";
import type { ChatStreamEvent } from "./chat-client";
import { isExpressTool, parseToolArgs } from "./stream-helpers";

/** Whether the client acts on this call: an express cue to play, or a registered tool to run. */
export function ownsCall(tools: ClientToolRegistry, name: string): boolean {
  return isExpressTool(name) || tools.get(name) !== undefined;
}

export interface ClientCallOutcome {
  /** The express cue the call played. */
  cue?: ExpressArgs;
  /** Set when a registered tool ran: its result and whether the model needs it back. */
  run?: { result: ClientToolResult; oneWay: boolean };
}

/**
 * Parses the call's arguments, plays its express cue on arrival (cue timing never waits for a
 * round trip), and runs the registered tool with a chip for as long as it runs. Arguments that do
 * not parse run nothing and play no cue: the call fails with an error result the model reads.
 * The request's signal aborts the running tool's. Returns undefined for a call the client does not own, or one with unparseable arguments and no
 * registered tool.
 */
export async function* runClientCall(
  tools: ClientToolRegistry,
  name: string,
  argsJson: string,
  signal?: AbortSignal,
  callId?: string,
  turnId?: string,
): AsyncGenerator<ChatStreamEvent, ClientCallOutcome | undefined> {
  const tool = tools.get(name);
  const express_call = isExpressTool(name);
  if (!tool && !express_call) return undefined;

  // The call's id and the tool's panel ride every state, so the same call pairs at both edges.
  const status = (state: "running" | "done" | "failed", toolId: string) => ({
    state,
    tool_id: toolId,
    ...(callId !== undefined ? { call_id: callId } : {}),
    ...(tool?.panel !== undefined ? { panel: tool.panel } : {}),
  });

  const parsed = parseToolArgs(argsJson);
  if ("error" in parsed) {
    if (!tool) return undefined;
    if (!express_call) {
      yield { type: "tool_status", status: status("running", name) };
      yield { type: "tool_status", status: status("failed", name) };
    }
    return {
      run: {
        result: `error: arguments JSON parse failed: ${parsed.error}`,
        oneWay: tool.oneWay === true,
      },
    };
  }

  const outcome: ClientCallOutcome = {};
  if (express_call) {
    outcome.cue = parsed.args as ExpressArgs;
    yield { type: "express", args: outcome.cue };
  }
  if (!tool) return outcome;

  let statusId = name;
  if (!express_call) {
    yield { type: "tool_status", status: status("running", statusId) };
  }
  // Each report the tool makes is yielded as it arrives, while the call still runs.
  const reports: string[] = [];
  let wake = (): void => {};
  let settled = false;
  const report = (id: string): void => {
    reports.push(id);
    wake();
  };
  const running = executeClientTool(
    tool,
    parsed.args,
    signal,
    callId,
    turnId,
    express_call ? undefined : report,
  ).finally(() => {
    settled = true;
    wake();
  });
  for (;;) {
    for (let id = reports.shift(); id !== undefined; id = reports.shift()) {
      statusId = id;
      yield { type: "tool_status", status: status("running", id) };
    }
    if (settled) break;
    await new Promise<void>((resolve) => {
      wake = resolve;
    });
  }
  const result = await running;
  if (!express_call)
    yield {
      type: "tool_status",
      status: status(toolFailed(tool, result) ? "failed" : "done", statusId),
    };
  outcome.run = { result, oneWay: tool.oneWay === true };
  return outcome;
}

/**
 * Whether the executed calls are answered back. A tool that answers a question always is; cue-only
 * calls only when the model stopped to wait for them — a response that already spoke would
 * otherwise be asked to speak it all over again.
 */
export function shouldAnswer(
  executed: ReadonlyArray<{ oneWay: boolean }>,
  modelWaited: boolean,
): boolean {
  return executed.length > 0 && (executed.some((e) => !e.oneWay) || modelWaited);
}
