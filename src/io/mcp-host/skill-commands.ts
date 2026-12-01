/** The Skill commands the `/` list offers. */

import type { McpHost, PluginHostSnapshot } from "./mcp-host";

export interface SkillCommand {
  name: string;
  description: string;
  hint: string;
  read(): Promise<string>;
}

export function skillCommands(
  _snapshot: PluginHostSnapshot | null,
  _host: Pick<McpHost, "skill">,
): SkillCommand[] {
  return [];
}
