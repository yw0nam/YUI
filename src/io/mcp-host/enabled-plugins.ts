/** The enabled plugins' tools with their summaries and skills with their descriptions, for the yui_run description and yui.plugins. */

import { builtinSkill } from "./builtin-skill";
import type {
  PluginHostPlugin,
  PluginHostSkill,
  PluginHostSnapshot,
  PluginHostTool,
} from "./mcp-host";

/** The meta key a plugin tool carries its own one-line summary under. */
const SUMMARY_META = "io.github.yw0nam.yui/summary";
const SUMMARY_MAX = 100;
/** The Agent Skills specification's limit for a skill `description`. */
const SKILL_DESCRIPTION_MAX = 1024;

export interface PluginLines {
  tools: Array<{ name: string; summary: string; skills?: string[] }>;
  skills: Array<{ name: string; description: string }>;
}

/** The tool's summary: its own meta summary, else the first sentence of its description. */
function summaryOf(tool: PluginHostTool): string {
  const meta = tool.meta?.[SUMMARY_META];
  if (typeof meta === "string" && meta.trim() !== "") return meta.trim().slice(0, SUMMARY_MAX);
  return sentenceSummary(tool.description ?? "");
}

function sentenceSummary(description: string): string {
  const paragraph = description.split(/\n\s*\n/)[0] ?? "";
  const collapsed = paragraph.replace(/\s+/g, " ").trim();
  const sentence = /^.*?[.!?](?=\s|$)/.exec(collapsed)?.[0] ?? collapsed;
  return sentence.slice(0, SUMMARY_MAX);
}

/** The plugin's skills no other holder hides. */
export function visibleSkills(plugin: PluginHostPlugin): PluginHostSkill[] {
  return plugin.skills.filter((skill) => !skill.hidden);
}

/** The visible skills the model may read, in the plugin's order. */
export function modelSkills(plugin: PluginHostPlugin): PluginHostSkill[] {
  return visibleSkills(plugin).filter((skill) => skill.modelInvocable !== false);
}

/** The enabled plugins' tools and the skills the model may read, then the built-in add-plugin skill. */
export function pluginLines(snapshot: PluginHostSnapshot | null): PluginLines {
  const plugins = snapshot?.plugins.filter((plugin) => plugin.enabled) ?? [];
  return {
    tools: plugins.flatMap((plugin) => {
      const skills = modelSkills(plugin).map((skill) => skill.name);
      return plugin.tools.map((tool) => ({
        name: tool.name,
        summary: summaryOf(tool),
        ...(skills.length ? { skills } : {}),
      }));
    }),
    skills: [
      ...plugins.flatMap((plugin) =>
        modelSkills(plugin).map((skill) => ({
          name: skill.name,
          description: skill.description.slice(0, SKILL_DESCRIPTION_MAX),
        })),
      ),
      { name: builtinSkill.name, description: builtinSkill.description },
    ],
  };
}

/** The declared tool of an enabled plugin with this exact name, with its plugin; undefined when none. */
export function findPluginTool(
  snapshot: PluginHostSnapshot | null,
  name: string,
): { tool: PluginHostTool; plugin: PluginHostPlugin } | undefined {
  for (const plugin of snapshot?.plugins.filter((p) => p.enabled) ?? []) {
    const tool = plugin.tools.find((t) => t.name === name);
    if (tool) return { tool, plugin };
  }
  return undefined;
}
