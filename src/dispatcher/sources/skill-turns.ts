/** skill-turns — the pet window's half of a Skill command. */

import type { UserInputSource } from "./user-input-source";

export function createSkillTurns(deps: {
  submit: UserInputSource["submit"];
  read: (call: { name: string; pluginId?: string }) => Promise<string>;
}): { submit: (...args: Parameters<UserInputSource["submit"]>) => void } {
  return { submit: deps.submit as never };
}
