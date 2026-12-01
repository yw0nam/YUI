/** yui.plugins.add and remove: a Plugin request asks the user, then the MCP host puts or removes the agent plugin. */

import { createLogger } from "../../../../logger";
import type { AgentOutcome, AgentSpec, McpHost } from "../../../mcp-host/mcp-host";
import type { YuiMethod } from "../run/namespace";
import { nameOf } from "./plugin-args";
import type { PluginDecision, PluginOutcome, RequestPlugin } from "./plugin-request-frame";

/** The host's time after the Allow answer, which the put or remove call starts at. */
const DEADLINE_MS = 45_000;
/** How long the answer waits for the outcome's snapshot event before it reads the snapshot itself. */
const EVENT_WAIT_MS = 1_000;

const NOT_ALLOWED: Record<Exclude<PluginDecision, object>, string> = {
  denied: "denied",
  "no answer": "denied: no answer in 60 s",
  busy: "error: a request is already waiting",
};

const log = createLogger("plugin-changes");

/** A host rejection as the add-plugin skill names it: these refusals bare, any other as an error. */
function hostText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text === "changed while waiting" || text === "timed out" || text.startsWith("invalid ")
    ? text
    : `error: ${text}`;
}

/** The answer for an outcome, and the card's failure reason when a server did not start. */
function outcomeText(outcome: AgentOutcome): { answer: string; failure?: string } {
  const failed = outcome.servers.find((s) => s.status === "failed" || s.status === "exited");
  if (failed) {
    const failure = `${failed.name} ${failed.phase ?? failed.status}: ${failed.reason ?? ""}`;
    return {
      answer: [`failed: ${failure}`, "log:", ...(outcome.logTail ?? [])].join("\n"),
      failure,
    };
  }
  const starting = outcome.servers.filter((s) => s.status === "starting").map((s) => s.name);
  if (starting.length > 0)
    return { answer: `starting: ${starting.join(", ")} (call yui.plugins.list() again later)` };
  return { answer: `running: ${outcome.tools.length} tools (${outcome.tools.join(", ")})` };
}

/** Resolves once the kept snapshot is at `revision`, reading it directly when no event brings it in time. */
async function reach(host: McpHost, revision: number): Promise<void> {
  const reached = () => (host.snapshot()?.revision ?? 0) >= revision;
  if (!reached()) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        stop();
        resolve();
      }, EVENT_WAIT_MS);
      const stop = host.subscribe(() => {
        if (!reached()) return;
        clearTimeout(timer);
        stop();
        resolve();
      });
    });
  }
  if (!reached())
    await host
      .readSnapshot()
      .catch((err) => log.warn("snapshot.read_failed", { error: String(err) }));
}

function specOf(value: unknown): AgentSpec {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new TypeError("yui.plugins.add: plugin must be an object");
  nameOf("add", (value as { name?: unknown }).name);
  return value as AgentSpec;
}

/** Shows a refusal after Allow on the card and answers it. */
function refused(settle: (outcome: PluginOutcome) => void, error: unknown): string {
  const text = hostText(error);
  settle({ ok: false, reason: text });
  return text;
}

export function createPluginChanges({
  host,
  presetId,
  request,
}: {
  host: McpHost;
  presetId: () => string;
  request: RequestPlugin;
}): { add: YuiMethod; remove: YuiMethod } {
  const add: YuiMethod = async (signal, value) => {
    const spec = specOf(value);
    let preview: Awaited<ReturnType<McpHost["agentPreview"]>>;
    try {
      preview = await host.agentPreview(spec);
    } catch (error) {
      return hostText(error);
    }
    const { approval, ...facts } = preview;
    const { decision, settle } = await request(
      {
        kind: approval.generation === null ? "add" : "update",
        plugin: { id: spec.name, description: spec.description, ...facts },
        expected_generation: approval.generation,
      },
      signal,
    );
    if (typeof decision === "string") return NOT_ALLOWED[decision];
    let outcome: AgentOutcome;
    try {
      outcome = await host.agentPut(spec, decision.secrets, presetId(), approval, DEADLINE_MS);
    } catch (error) {
      return refused(settle, error);
    }
    const { answer, failure } = outcomeText(outcome);
    settle(failure === undefined ? { ok: true } : { ok: false, reason: failure });
    await reach(host, outcome.revision);
    return answer;
  };

  const remove: YuiMethod = async (signal, name) => {
    const id = nameOf("remove", name);
    const plugin = host.snapshot()?.plugins.find((p) => p.id === id);
    if (!plugin) return `error: unknown plugin: ${id}`;
    if (plugin.source !== "agent") return "error: not added by an agent";
    const approval = await host.agentToken(id);
    const { decision, settle } = await request(
      {
        kind: "remove",
        plugin: {
          id,
          description: plugin.description ?? "",
          servers: [],
          files: [],
          filesChanged: null,
          env: [],
          secrets: [],
          skills: [],
        },
        expected_generation: approval.generation,
      },
      signal,
    );
    if (typeof decision === "string") return NOT_ALLOWED[decision];
    try {
      await host.agentRemove(approval, DEADLINE_MS);
    } catch (error) {
      return refused(settle, error);
    }
    settle({ ok: true });
    return "removed";
  };

  return { add, remove };
}
