/** The Skill commands the `/` list offers: the built-in add-plugin skill, then each user-invocable plugin skill as `<plugin>:<skill>`. */

import { builtinSkill } from "./builtin-skill";
import type { McpHost, PluginHostSnapshot } from "./mcp-host";

export interface SkillCommand {
  /** What the user types after `/`. */
  name: string;
  description: string;
  /** The skill's `argument-hint`; empty when it gives none. */
  hint: string;
  /** Reads the skill's body from the host now. */
  read(): Promise<string>;
}

/** Every Skill command of the snapshot's enabled plugins, a skill another plugin hides included. */
export function skillCommands(
  snapshot: PluginHostSnapshot | null,
  host: Pick<McpHost, "skill">,
): SkillCommand[] {
  const plugins = snapshot?.plugins.filter((plugin) => plugin.enabled) ?? [];
  return [
    {
      name: builtinSkill.name,
      description: builtinSkill.description,
      hint: builtinSkill.argumentHint,
      read: () => host.skill(builtinSkill.name),
    },
    ...plugins.flatMap((plugin) =>
      plugin.skills
        .filter((skill) => skill.userInvocable !== false && !/[/:]/.test(skill.name))
        .map((skill) => ({
          name: `${plugin.id}:${skill.name}`,
          description: skill.description,
          hint: skill.argumentHint ?? "",
          read: () => host.skill(skill.name, plugin.id),
        })),
    ),
  ];
}

/** Calls `cb` with the Skill commands now and on each newer snapshot; returns the unsubscribe. */
export function watchSkillCommands(
  host: Pick<McpHost, "skill" | "snapshot" | "subscribe">,
  cb: (commands: SkillCommand[]) => void,
): () => void {
  cb(skillCommands(host.snapshot(), host));
  return host.subscribe((snapshot) => cb(skillCommands(snapshot, host)));
}
