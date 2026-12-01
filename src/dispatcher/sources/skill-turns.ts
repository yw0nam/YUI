/**
 * skill-turns — the pet window's half of a Skill command: it reads the skill's body from the MCP
 * host and submits the message as a user turn carrying it, or, when the body cannot be read, as
 * the plain `/<name> <args>` line. While a read is pending every later submit waits behind it, so
 * turns leave in the order they were sent.
 */

import type { SkillCall } from "../../contract";
import { skillCommandName } from "../../io/mcp-host/skill-commands";
import type { UserInputSource } from "./user-input-source";

/** The user input source's submit, with a Skill command in place of its read turn. */
export type SkillTurnSubmit = (
  text: string,
  images?: string[],
  routed?: Parameters<UserInputSource["submit"]>[2],
  threads?: Parameters<UserInputSource["submit"]>[3],
  skill?: SkillCall,
) => void;

export function createSkillTurns(deps: {
  submit: UserInputSource["submit"];
  /** The skill's body: the plugin's own skill with `pluginId`, the built-in by name without it. */
  read: (call: Omit<SkillCall, "args">) => Promise<string>;
}): { submit: SkillTurnSubmit } {
  let queue: Promise<void> = Promise.resolve();
  let pending = 0;
  return {
    submit(text, images, routed, threads, skill) {
      if (!skill && pending === 0) {
        deps.submit(text, images, routed, threads);
        return;
      }
      pending++;
      const body = skill
        ? deps.read(skill).catch(() => undefined)
        : Promise.resolve<string | undefined>(undefined);
      queue = queue
        .then(() => body)
        .then((read) => {
          pending--;
          if (!skill) deps.submit(text, images, routed, threads);
          else if (read === undefined)
            deps.submit(
              `/${skillCommandName(skill)} ${skill.args}`.trimEnd(),
              images,
              routed,
              threads,
            );
          else
            deps.submit(text, images, routed, threads, {
              name: skillCommandName(skill),
              body: read,
              args: skill.args,
            });
        });
    },
  };
}
