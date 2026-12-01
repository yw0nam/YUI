/** The Skill commands the `/` list offers: the built-in add-plugin skill, then each user-invocable plugin skill as `<plugin>:<skill>`. */

import type { SkillCall } from "../../contract";
import { builtinSkill } from "./builtin-skill";
import type { McpHost, PluginHostSnapshot } from "./mcp-host";

export interface SkillCommand {
  /** What the user types after `/`. */
  name: string;
  description: string;
  /** The skill's `argument-hint`; empty when it gives none. */
  hint: string;
  /** The skill a message that runs it carries. */
  call: Omit<SkillCall, "args">;
}

/** What the user types after `/` for the skill a call names. */
export function skillCommandName(call: Omit<SkillCall, "args">): string {
  return call.pluginId === undefined ? call.name : `${call.pluginId}:${call.name}`;
}

/** Every Skill command of the snapshot's enabled plugins, a skill another plugin hides included. */
export function skillCommands(snapshot: PluginHostSnapshot | null): SkillCommand[] {
  const plugins = snapshot?.plugins.filter((plugin) => plugin.enabled) ?? [];
  const calls: Array<Omit<SkillCommand, "name">> = [
    {
      description: builtinSkill.description,
      hint: builtinSkill.argumentHint,
      call: { name: builtinSkill.name },
    },
    ...plugins.flatMap((plugin) =>
      plugin.skills
        .filter((skill) => skill.userInvocable !== false && !/[/:]/.test(skill.name))
        .map((skill) => ({
          description: skill.description,
          hint: skill.argumentHint ?? "",
          call: { name: skill.name, pluginId: plugin.id },
        })),
    ),
  ];
  return calls.map((command) => ({ name: skillCommandName(command.call), ...command }));
}

/** Calls `cb` with the Skill commands now and on each newer snapshot; returns the unsubscribe. */
export function watchSkillCommands(
  host: Pick<McpHost, "snapshot" | "subscribe">,
  cb: (commands: SkillCommand[]) => void,
): () => void {
  cb(skillCommands(host.snapshot()));
  return host.subscribe((snapshot) => cb(skillCommands(snapshot)));
}
