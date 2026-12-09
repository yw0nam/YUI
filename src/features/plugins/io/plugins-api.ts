/** yui.plugins: the enabled plugins' tools and skills. */

import { oneLine } from "../../../io/chat/one-line";
import { TURN_STOPPED } from "../../../io/chat/tools/client-tools";
import type { PluginsNamespace, YuiMethod } from "../../../io/chat/tools/run/namespace";
import type { RequestPlugin } from "../../../io/chat/tools/run/plugin-request-frame";
import { findPluginTool, modelSkills, pluginLines } from "../../../io/mcp-host/enabled-plugins";
import type { McpHost } from "../../../io/mcp-host/mcp-host";
import { firstViolation } from "./first-violation";
import { nameOf } from "./plugin-args";
import { createPluginChanges } from "./plugin-changes";
import { pluginToolResult } from "./plugin-result";

const PLUGINS_DECLARATION = `  plugins: {
    /** The enabled plugins' tools. */
    list(): Promise<{ name: string; summary: string; skills?: string[] }[]>;
    /** The tool's description and JSON input schema, or "error: unknown tool: <name>". */
    describe(name: string): Promise<{ description: string; input_schema: object; skills?: string[] } | \`error: \${string}\`>;
    /** Runs the tool; args that break its input schema throw. A failure is text starting with "error:". */
    call(name: string, args?: object): Promise<{ text: string; images: ImageHandle[] }>;
    /** Asks the user, then adds the plugin, or updates the agent plugin of that name. Answers "running: …", "starting: …", "failed: …", "denied…", "changed while waiting", "timed out", "invalid <field>: <why>" or "error: …". */
    add(plugin: { name: string; description: string; mcpServers: Record<string, { command: string; args?: string[]; env?: Record<string, string> }>; files?: Record<string, string>; secrets?: string[] }): Promise<string>;
    /** Asks the user, then removes a plugin added with add. Answers "removed", "denied…", "changed while waiting", "timed out" or "error: …". */
    remove(name: string): Promise<string>;
  };`;

/** One tool or skill as a `name — text` entry; the name alone when the text is empty. */
function listEntry(name: string, text: string): string {
  const label = oneLine(name);
  const detail = oneLine(text);
  return detail === "" ? label : `${label} — ${detail}`;
}

const failure = (error: unknown): string =>
  `error: ${error instanceof Error ? error.message : String(error)}`;

export function createPluginsApi({
  host,
  presetId,
  request,
}: {
  host: McpHost;
  presetId: () => string;
  /** Asks the user before an add, update or remove. */
  request: RequestPlugin;
}): PluginsNamespace {
  const list: YuiMethod = async () => pluginLines(host.snapshot()).tools;

  const describe: YuiMethod = async (_signal, name) => {
    const found = findPluginTool(host.snapshot(), nameOf("describe", name));
    if (!found) return `error: unknown tool: ${name}`;
    const skills = modelSkills(found.plugin).map((skill) => skill.name);
    return {
      description: found.tool.description ?? "",
      input_schema: found.tool.inputSchema,
      ...(skills.length ? { skills } : {}),
    };
  };

  const call: YuiMethod = async (signal, name, args) => {
    const toolName = nameOf("call", name);
    // The sandbox hands an omitted argument over as null.
    const toolArgs = args ?? {};
    if (typeof toolArgs !== "object" || Array.isArray(toolArgs))
      throw new TypeError("yui.plugins.call: args must be an object");
    const tool = findPluginTool(host.snapshot(), toolName)?.tool;
    if (!tool) return { text: `error: unknown tool: ${toolName}`, images: [] };
    const bad = firstViolation(tool.inputSchema, toolArgs);
    if (bad)
      throw new TypeError(
        `yui.plugins.call: invalid arguments (${bad})\ninput schema: ${JSON.stringify(tool.inputSchema)}`,
      );
    if (signal.aborted) return { text: TURN_STOPPED, images: [] };
    const callId = crypto.randomUUID();
    const onAbort = (): void => {
      void host.cancel(callId).catch(() => {});
    };
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      const result = pluginToolResult(await host.call(callId, toolName, toolArgs, presetId()));
      return typeof result === "string" ? { text: result, images: [] } : result;
    } catch (error) {
      return { text: failure(error), images: [] };
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  };

  const skill = (name: string): Promise<string> =>
    host.skill(name).catch((error: unknown) => {
      const text = failure(error);
      if (!text.startsWith("error: unknown plugin skill: ")) return text;
      const names = pluginLines(host.snapshot())
        .skills.map((entry) => entry.name)
        .join(", ");
      return `${text}; skills: ${names}`;
    });

  return {
    methods: {
      list,
      describe,
      call,
      ...createPluginChanges({ host, presetId, request }),
    },
    declaration: PLUGINS_DECLARATION,
    skill,
    listing: (): string => {
      const lines = pluginLines(host.snapshot());
      const sentence = (lead: string, entries: string[]) => {
        if (entries.length === 0) return "";
        const text = `${lead}: ${entries.join(" · ")}`;
        return /[.!?]$/.test(text) ? text : `${text}.`;
      };
      return [
        sentence(
          "Plugin tools, run with yui.plugins.call",
          lines.tools.map((tool) => listEntry(tool.name, tool.summary)),
        ),
        sentence(
          'Plugin skills, read with help("plugin:<name>")',
          lines.skills.map((skill) => listEntry(skill.name, skill.description)),
        ),
      ]
        .filter(Boolean)
        .join(" ");
    },
  };
}
